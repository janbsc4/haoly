import Foundation
import HaolyCore
import Observation

/// What the window shows.
enum Screen: Hashable {
    case study(StudyView)
    case packs
    case listen
    case chat

    static let all: [Screen] = StudyView.allCases.map(Screen.study) + [.packs, .listen, .chat]
}

@Observable
final class StudyModel: StudyOwner {
    let library: Library
    @ObservationIgnored let units: [StudyUnit]
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private var store: LearnerStore?
    @ObservationIgnored private let failure = SaveFailure()
    /// Whose state this is, or nil for a guest.
    private(set) var uid: String?
    /// Called when the learner changed something, so that it can be sent to their account.
    @ObservationIgnored var onChange: (() -> Void)?
    @ObservationIgnored private var counting: Task<Void, Never>?
    @ObservationIgnored private let speech = SpeechEngine()
    /// Read on the first search or filter.
    @ObservationIgnored private lazy var search = Content.load("search.json") {
        try CardSearch(contentsOf: $0, cards: library.cards)
    }

    private(set) var state: LearnerState
    private(set) var session: StudySession
    /// Counts the cards shown, so the card view can tell a new card from a changed one.
    private(set) var presentation = 0
    private(set) var savingFailed = false
    /// How many cards each view offers under the current filter.
    private(set) var counts: [StudyView: Int] = [:]

    private(set) var screen: Screen
    /// The pack whose opening sheet is showing.
    var packToOpen: Pack?
    private(set) var filter = CardFilter()
    /// The cards that pass `filter`, or nil when it is empty.
    @ObservationIgnored private var matching: Set<String>?

    var locale: AppLocale {
        didSet {
            remember(locale.rawValue, Preference.locale)
            matching = matches(filter)
            updateCounts()
        }
    }
    var showsPromptPinyin: Bool { didSet { remember(showsPromptPinyin, Preference.pinyin) } }
    var isMuted: Bool {
        didSet {
            remember(isMuted, Preference.muted)
            if isMuted { speech.stop() }
        }
    }
    /// Nil follows the best voice installed.
    var voiceId: String? {
        didSet {
            remember(voiceId, Preference.voice)
            speech.use(voiceId)
            speech.speak("你好，很高兴认识你。")
        }
    }

    private enum Preference {
        static let locale = "locale"
        static let pinyin = "promptPinyin"
        static let muted = "muted"
        static let voice = "voice"
        static let view = "view"
    }

    private func remember(_ value: Any?, _ key: String) {
        if store != nil { UserDefaults.standard.set(value, forKey: key) }
    }

    /// Without a directory nothing is saved, for measuring and for pictures.
    init(library: Library, directory: URL?, uid: String?) {
        self.library = library
        self.directory = directory
        let units = StudyRules.createStudyUnits(library.cards)
        self.units = units

        let defaults = UserDefaults.standard
        defaults.register(defaults: [Preference.pinyin: true])
        let language = Locale.preferredLanguages.lazy.compactMap { AppLocale(rawValue: String($0.prefix(2))) }.first
        locale = defaults.string(forKey: Preference.locale).flatMap(AppLocale.init) ?? language ?? .en
        showsPromptPinyin = defaults.bool(forKey: Preference.pinyin)
        isMuted = defaults.bool(forKey: Preference.muted)
        voiceId = defaults.string(forKey: Preference.voice)

        var store = directory.map { [failure] in LearnerStore(directory: $0, uid: uid, onFailure: failure.report) }
        var saved = store?.load()
        // Without its file the account has to be read again, which takes signing in.
        let isMissing = uid != nil && saved == nil
        if isMissing {
            store = directory.map { [failure] in LearnerStore(directory: $0, onFailure: failure.report) }
            saved = store?.load()
        }
        self.uid = isMissing ? nil : uid
        self.store = store
        let state = saved ?? LearnerState(firstPackId: library.packs[0].id)
        self.state = state

        // Come back to the last view, unless it has nothing to show.
        let lastView = directory == nil ? nil : defaults.string(forKey: Preference.view).flatMap(StudyView.init)
        let view = lastView.flatMap { state.count(units, view: $0, matching: nil) > 0 ? $0 : nil } ?? .study
        screen = .study(view)
        session = StudySession(view: view, units: units, state: state, now: Self.now, random: Self.random)
        failure.model = self
        updateCounts()
        speech.prepare(voiceId)
    }

    var strings: Strings { library.strings[locale] }

    // MARK: Moving around

    func show(_ screen: Screen) {
        guard screen != self.screen else { return }
        self.screen = screen
        // Coming back from another screen continues the session where it was.
        guard case .study(let view) = screen, view != session.view else { return }
        remember(view.rawValue, Preference.view)
        startSession(view)
    }

    func apply(_ filter: CardFilter) {
        guard filter != self.filter else { return }
        self.filter = filter
        matching = matches(filter)
        updateCounts()
        startSession(session.view)
    }

    private func matches(_ filter: CardFilter) -> Set<String>? {
        filter.isActive ? search.matches(filter, locale: locale) : nil
    }

    /// Finds a card that Léi used, in the view that has it.
    func review(_ card: Card) {
        let isLearning = units.contains { $0.card.id == card.id && state.progress[$0.key]?.status == .learning }
        show(.study(isLearning ? .study : .mastered))
        apply(CardFilter(query: card.word.hanzi.text))
    }

    // MARK: The current card

    var content: CardContent? { content(of: session, presentation: presentation) }

    /// The card that follows this one, unless the answer changes the queue.
    var upcomingContent: CardContent? {
        content(of: session.afterCurrentCard(state), presentation: presentation + 1)
    }

    private func content(of session: StudySession, presentation: Int) -> CardContent? {
        guard let unit = session.current, let pack = library.packs.first(where: { $0.id == unit.card.packId }) else {
            return nil
        }
        return CardContent(
            presentation: presentation, unit: unit, packTitle: pack.title[locale], isReview: session.isReview,
            locale: locale, strings: strings, showsPromptPinyin: showsPromptPinyin, isMuted: isMuted
        )
    }

    // MARK: Studying

    func reveal() {
        guard !session.isRevealed, let unit = session.current else { return }
        session.reveal()
        if unit.card.kind != .concept { speakCurrentCard() }
    }

    func choose(_ choice: StudySession.Choice) {
        guard session.choose(choice, state: &state, now: Self.now) else { return }
        presentation += 1
        stateChanged()
    }

    func skip() {
        guard session.offersSkip else { return }
        session.skip(state)
        presentation += 1
    }

    func restartSession() { startSession(session.view) }

    private func startSession(_ view: StudyView) {
        session = StudySession(
            view: view, units: units, state: state, matching: matching, now: Self.now, random: Self.random
        )
        presentation += 1
    }

    func speakCurrentCard() {
        guard let card = session.current?.card else { return }
        speak(card.word.hanzi.text)
    }

    func speak(_ text: String, slowly: Bool = false) {
        if !isMuted { speech.speak(text, slowly: slowly) }
    }

    func stopSpeaking() { speech.stop() }

    /// Every Chinese voice on this Mac, best first.
    func voices() async -> [SpeechEngine.Voice] { await speech.voices() }

    func toggleFavorite() {
        guard let card = session.current?.card else { return }
        state.toggleFavorite(card, now: Self.now)
        if session.leaveCardOutsideView(state) { presentation += 1 }
        stateChanged()
    }

    // MARK: Packs

    var suggestedPack: Pack? { state.suggestedPack(library.packs, units: units) }

    func open(_ pack: Pack) {
        let wasCompleted = session.current == nil
        state.openPack(pack.id, now: Self.now)
        session.add(visible(units.filter { $0.card.packId == pack.id }), random: Self.random)
        if wasCompleted { presentation += 1 }
        stateChanged()
    }

    // MARK: Accounts

    var freshState: LearnerState { LearnerState(firstPackId: library.packs[0].id) }

    /// Takes over someone's study state, after signing in or out.
    func adopt(_ state: LearnerState, uid: String?) {
        let old = self.uid == uid ? nil : store
        if old != nil {
            store = directory.map { [failure] in LearnerStore(directory: $0, uid: uid, onFailure: failure.report) }
        }
        store?.save(state)
        // The new file must be there before the old one goes.
        store?.flush()
        old?.delete()
        self.uid = uid
        self.state = state
        updateCounts()
        restartSession()
    }

    /// Takes in what other devices changed, without interrupting the session.
    func replaceState(_ new: LearnerState) {
        let old = state
        state = new
        store?.save(new)
        updateCounts()
        if new.resetAt != old.resetAt { return restartSession() }
        let opened = Set(new.openPackIds).subtracting(old.openPackIds)
        if session.queue.isEmpty {
            if counts[session.view] ?? 0 > 0 { restartSession() }
        } else if !opened.isEmpty {
            let wasCompleted = session.current == nil
            session.add(visible(units.filter {
                opened.contains($0.card.packId) && new.progress[$0.key]?.status != .known
            }), random: Self.random)
            if wasCompleted { presentation += 1 }
        }
    }

    private func visible(_ units: [StudyUnit]) -> [StudyUnit] {
        units.filter { matching?.contains($0.card.id) ?? true }
    }

    func resetStudy() {
        state.reset(firstPackId: library.packs[0].id, now: Self.now)
        stateChanged()
        updateCounts()
        restartSession()
    }

    private func stateChanged() {
        store?.save(state)
        onChange?()
        // Counting takes longer than showing the next card, so the card goes first.
        guard counting == nil else { return }
        counting = Task {
            try? await Task.sleep(for: .milliseconds(150))
            counting = nil
            updateCounts()
        }
    }

    private func updateCounts() {
        for view in StudyView.allCases {
            let count = state.count(units, view: view, matching: matching)
            if counts[view] != count { counts[view] = count }
        }
    }

    func finishSaving() {
        store?.flush()
    }

    private static var now: Int { Int(Date.now.timeIntervalSince1970 * 1000) }
    nonisolated private static func random() -> Double { .random(in: 0..<1) }

    /// Carries a failed save from the store's queue to the interface.
    private final class SaveFailure {
        weak var model: StudyModel?

        nonisolated func report() {
            Task { @MainActor in model?.savingFailed = true }
        }
    }
}

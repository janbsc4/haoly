import Foundation
import HaolyCore
import Observation

@Observable
final class StudyModel {
    let library: Library
    @ObservationIgnored private let units: [StudyUnit]
    @ObservationIgnored private let store: LearnerStore?
    @ObservationIgnored private let speech = SpeechEngine()

    private(set) var state: LearnerState
    private(set) var session: StudySession
    /// Counts the cards shown, so the card view can tell a new card from a changed one.
    private(set) var presentation = 0
    private(set) var savingFailed = false

    var locale: AppLocale { didSet { UserDefaults.standard.set(locale.rawValue, forKey: Preference.locale) } }
    var showsPromptPinyin: Bool { didSet { UserDefaults.standard.set(showsPromptPinyin, forKey: Preference.pinyin) } }
    var isMuted: Bool {
        didSet {
            UserDefaults.standard.set(isMuted, forKey: Preference.muted)
            if isMuted { speech.stop() }
        }
    }

    private enum Preference {
        static let locale = "locale"
        static let pinyin = "promptPinyin"
        static let muted = "muted"
    }

    /// Without a directory nothing is saved, for measuring.
    init(library: Library, directory: URL?) {
        self.library = library
        units = StudyRules.createStudyUnits(library.cards)

        let defaults = UserDefaults.standard
        let language = Locale.preferredLanguages.lazy.compactMap { AppLocale(rawValue: String($0.prefix(2))) }.first
        locale = defaults.string(forKey: Preference.locale).flatMap(AppLocale.init) ?? language ?? .en
        showsPromptPinyin = defaults.bool(forKey: Preference.pinyin)
        isMuted = defaults.bool(forKey: Preference.muted)

        let failure = SaveFailure()
        store = directory.map { LearnerStore(directory: $0, onFailure: failure.report) }
        let state = store?.load() ?? LearnerState(firstPackId: library.packs[0].id)
        self.state = state
        session = Self.newSession(units: units, state: state)
        failure.model = self
        speech.prepare()
    }

    var strings: Strings { library.strings[locale] }

    var content: CardContent? { content(of: session, presentation: presentation) }

    /// The card that follows this one, unless the answer changes the queue.
    var upcomingContent: CardContent? {
        var next = session
        next.skip(progress: state.progress)
        return content(of: next, presentation: presentation + 1)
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
        store?.save(state)
    }

    func skip() {
        session.skip(progress: state.progress)
        presentation += 1
    }

    func startSession() {
        session = Self.newSession(units: units, state: state)
        presentation += 1
    }

    func speakCurrentCard() {
        guard !isMuted, let card = session.current?.card else { return }
        speech.speak(card.word.hanzi.text)
    }

    func toggleFavorite() {
        guard let card = session.current?.card else { return }
        state.toggleFavorite(card, now: Self.now)
        store?.save(state)
    }

    func open(_ pack: Pack) {
        let wasCompleted = session.current == nil
        state.openPack(pack.id, now: Self.now)
        session.add(units.filter { $0.card.packId == pack.id }, random: Self.random)
        if wasCompleted { presentation += 1 }
        store?.save(state)
    }

    func finishSaving() {
        store?.flush()
    }

    private static var now: Int { Int(Date.now.timeIntervalSince1970 * 1000) }
    nonisolated private static func random() -> Double { .random(in: 0..<1) }

    private static func newSession(units: [StudyUnit], state: LearnerState) -> StudySession {
        StudySession(units: units, state: state, now: now, random: random)
    }

    /// Carries a failed save from the store's queue to the interface.
    private final class SaveFailure {
        weak var model: StudyModel?

        nonisolated func report() {
            Task { @MainActor in model?.savingFailed = true }
        }
    }
}

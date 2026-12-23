import Foundation
import HaolyCore
import Observation

/// Who is studying: their progress, preferences and voice. Every window shows the same learner.
@Observable
final class Learner: StudyOwner {
    let library: Library
    @ObservationIgnored let units: [StudyUnit]
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private var store: LearnerStore?
    @ObservationIgnored private let failure = SaveFailure()
    /// Whose state this is, or nil for a guest.
    private(set) var uid: String?
    /// Called when the learner changed something, so that it can be sent to their account.
    @ObservationIgnored var onChange: (() -> Void)?
    /// What each open window studies.
    @ObservationIgnored private let windows = NSHashTable<StudyModel>.weakObjects()
    @ObservationIgnored private let speech = SpeechEngine()
    @ObservationIgnored private var utterance = 0
    /// Read on the first search or filter.
    @ObservationIgnored private lazy var search = Content.load("search.json") {
        try CardSearch(contentsOf: $0, cards: library.cards)
    }

    private(set) var state: LearnerState
    private(set) var savingFailed = false

    var locale: AppLocale {
        didSet {
            remember(locale.rawValue, Preference.locale)
            windows.allObjects.forEach { $0.languageChanged() }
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
    /// The study view to come back to in a new window.
    var lastView: StudyView {
        didSet { remember(lastView.rawValue, Preference.view) }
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
        units = StudyRules.createStudyUnits(library.cards)

        let defaults = UserDefaults.standard
        defaults.register(defaults: [Preference.pinyin: true])
        let language = Locale.preferredLanguages.lazy.compactMap { AppLocale(rawValue: String($0.prefix(2))) }.first
        locale = defaults.string(forKey: Preference.locale).flatMap(AppLocale.init) ?? language ?? .en
        showsPromptPinyin = defaults.bool(forKey: Preference.pinyin)
        isMuted = defaults.bool(forKey: Preference.muted)
        voiceId = defaults.string(forKey: Preference.voice)
        lastView = directory == nil ? .study : defaults.string(forKey: Preference.view).flatMap(StudyView.init) ?? .study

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
        state = saved ?? LearnerState(firstPackId: library.packs[0].id)
        failure.learner = self
        speech.prepare(voiceId)
    }

    var strings: Strings { library.strings[locale] }

    func follow(_ window: StudyModel) { windows.add(window) }

    func matches(_ filter: CardFilter) -> Set<String>? {
        filter.isActive ? search.matches(filter, locale: locale) : nil
    }

    // MARK: Speaking

    /// Returns a number to stop it by.
    @discardableResult
    func speak(_ text: String, slowly: Bool = false) -> Int {
        utterance += 1
        if !isMuted { speech.speak(text, slowly: slowly) }
        return utterance
    }

    /// Does nothing when something else has been said since, such as in another window.
    func stopSpeaking(_ number: Int) {
        if number == utterance { speech.stop() }
    }

    /// Every Chinese voice on this Mac, best first.
    func voices() async -> [SpeechEngine.Voice] { await speech.voices() }

    // MARK: Changing what is saved

    /// Saves what `change` did, and sends it to the account and every window.
    func change(_ change: (inout LearnerState) -> Void) {
        replace(change)
        onChange?()
    }

    private func replace(isSomeoneElse: Bool = false, _ change: (inout LearnerState) -> Void) {
        let (resetAt, openPacks) = (state.resetAt, state.openPackIds)
        change(&state)
        store?.save(state)
        let startedOver = isSomeoneElse || state.resetAt != resetAt
        let opened = Set(state.openPackIds).subtracting(openPacks)
        windows.allObjects.forEach { $0.learnerChanged(opened: opened, startedOver: startedOver) }
    }

    func open(_ pack: Pack) { change { $0.openPack(pack.id, now: Self.now) } }

    func resetStudy() { change { $0.reset(firstPackId: library.packs[0].id, now: Self.now) } }

    // MARK: Accounts

    var freshState: LearnerState { LearnerState(firstPackId: library.packs[0].id) }

    /// Takes over someone's study state, after signing in or out.
    func adopt(_ state: LearnerState, uid: String?) {
        let old = self.uid == uid ? nil : store
        if old != nil {
            store = directory.map { [failure] in LearnerStore(directory: $0, uid: uid, onFailure: failure.report) }
        }
        self.uid = uid
        replace(isSomeoneElse: true) { $0 = state }
        // The new file must be there before the old one goes.
        store?.flush()
        old?.delete()
    }

    /// Takes in what other devices changed.
    func replaceState(_ new: LearnerState) { replace { $0 = new } }

    func finishSaving() { store?.flush() }

    static var now: Int { Int(Date.now.timeIntervalSince1970 * 1000) }

    /// Carries a failed save from the store's queue to the interface.
    private final class SaveFailure {
        weak var learner: Learner?

        nonisolated func report() {
            Task { @MainActor in learner?.savingFailed = true }
        }
    }
}

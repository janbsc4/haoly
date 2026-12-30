import AppKit
import HaolyCore
import Observation

/// The learner with their preferences and voice. Every window shows the same one.
@Observable
final class Learner {
    /// Their cards and progress, which the preferences do not touch.
    let study: LearnerModel
    /// Whether preferences are kept.
    @ObservationIgnored private let remembers: Bool
    @ObservationIgnored private let speech = SpeechEngine()
    @ObservationIgnored private var utterance = 0
    @ObservationIgnored private lazy var chime = Bundle.main.url(forResource: "mastered", withExtension: "wav")
        .flatMap { NSSound(contentsOf: $0, byReference: false) }

    var locale: AppLocale {
        get { study.locale }
        set {
            study.locale = newValue
            remember(newValue.rawValue, Preference.locale)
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
        if remembers { UserDefaults.standard.set(value, forKey: key) }
    }

    /// Without a directory nothing is saved, for measuring and for pictures.
    init(library: Library, directory: URL?, uid: String?) {
        remembers = directory != nil
        let defaults = UserDefaults.standard
        defaults.register(defaults: [Preference.pinyin: true])
        let language = Locale.preferredLanguages.lazy.compactMap { AppLocale(rawValue: String($0.prefix(2))) }.first
        study = LearnerModel(
            library: library,
            search: { Content.load("search.json") { try CardSearch(contentsOf: $0, cards: library.cards) } },
            directory: directory, uid: uid,
            locale: defaults.string(forKey: Preference.locale).flatMap(AppLocale.init) ?? language ?? .en
        )
        showsPromptPinyin = defaults.bool(forKey: Preference.pinyin)
        isMuted = defaults.bool(forKey: Preference.muted)
        voiceId = defaults.string(forKey: Preference.voice)
        lastView = directory == nil ? .study : defaults.string(forKey: Preference.view).flatMap(StudyView.init) ?? .study
        speech.prepare(voiceId)
    }

    // What most of the interface reads.
    var library: Library { study.library }
    var units: [StudyUnit] { study.units }
    var uid: String? { study.uid }
    var state: LearnerState { study.state }
    var strings: Strings { study.strings }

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

    /// A card has been mastered.
    func playChime() {
        guard !isMuted else { return }
        chime?.stop()
        chime?.play()
    }

    /// Every Chinese voice on this Mac, best first.
    func voices() async -> [SpeechEngine.Voice] { await speech.voices() }
}

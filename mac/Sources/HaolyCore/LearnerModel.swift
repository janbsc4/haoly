import Foundation
import Observation

/// Something that shows a learner's cards, such as a session, and hears when they change.
@MainActor public protocol LearnerFollower: AnyObject {
    /// `opened` holds the packs that were opened, and `startedOver` says that nothing is left
    /// of what was studied, or that someone else is studying now.
    func learnerChanged(opened: Set<String>, startedOver: Bool)
    func languageChanged()
}

/// Who is studying, a guest or an account, and what they have studied, saved after each change.
@MainActor @Observable public final class LearnerModel: StudyOwner {
    public let library: Library
    @ObservationIgnored public let units: [StudyUnit]
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private var store: LearnerStore?
    @ObservationIgnored private let makeSearch: () -> CardSearch
    /// Read on the first search or filter.
    @ObservationIgnored private lazy var search = makeSearch()
    @ObservationIgnored private var followers: [Weak] = []
    /// Whose state this is, or nil for a guest.
    public private(set) var uid: String?
    public private(set) var state: LearnerState
    public private(set) var savingFailed = false
    /// Called when the learner changed something, so that it can be sent to their account.
    @ObservationIgnored var onChange: (() -> Void)?
    public var locale: AppLocale {
        didSet { if locale != oldValue { eachFollower { $0.languageChanged() } } }
    }

    private struct Weak { weak var follower: (any LearnerFollower)? }

    /// Without a directory nothing is saved, for measuring and for pictures.
    public init(
        library: Library, search: @escaping () -> CardSearch, directory: URL?, uid: String?, locale: AppLocale
    ) {
        self.library = library
        self.directory = directory
        self.locale = locale
        makeSearch = search
        units = StudyRules.createStudyUnits(library.cards)
        state = LearnerState(firstPackId: library.packs[0].id)

        store = makeStore(uid)
        if let saved = store?.load() {
            self.uid = uid
            state = saved
        } else if uid != nil {
            // Without its file the account has to be read again, which takes signing in.
            store = makeStore(nil)
            if let saved = store?.load() { state = saved }
        }
    }

    private func makeStore(_ uid: String?) -> LearnerStore? {
        directory.map {
            LearnerStore(directory: $0, uid: uid) { [weak self] in
                Task { @MainActor [weak self] in self?.savingFailed = true }
            }
        }
    }

    public var strings: Strings { library.strings[locale] }

    /// Milliseconds since 1970.
    public static var now: Int { Int(Date.now.timeIntervalSince1970 * 1000) }

    /// The cards that pass `filter`, or nil when it is empty.
    func matches(_ filter: CardFilter) -> Set<String>? {
        filter.isActive ? search.matches(filter, locale: locale) : nil
    }

    // MARK: Changing what is saved

    /// Saves what `change` did, and sends it to the account and every follower.
    public func change(_ change: (inout LearnerState) -> Void) {
        replace(change)
        onChange?()
    }

    private func replace(isSomeoneElse: Bool = false, _ change: (inout LearnerState) -> Void) {
        let before = state
        // `change` may read `state`, so it works on a copy.
        var changed = state
        change(&changed)
        state = changed
        store?.save(changed)
        let startedOver = isSomeoneElse || changed.resetAt != before.resetAt
        let opened = Set(changed.openPackIds).subtracting(before.openPackIds)
        eachFollower { $0.learnerChanged(opened: opened, startedOver: startedOver) }
    }

    public func open(_ pack: Pack) { change { $0.openPack(pack.id, now: Self.now) } }

    /// Forgets everything a guest studied. `AccountModel.startOver` does it for anyone.
    public func startOver() { change { $0.reset(firstPackId: library.packs[0].id, now: Self.now) } }

    public func finishSaving() { store?.flush() }

    // MARK: Followers

    public func follow(_ follower: any LearnerFollower) {
        followers = followers.filter { $0.follower != nil } + [Weak(follower: follower)]
    }

    private func eachFollower(_ tell: (any LearnerFollower) -> Void) {
        followers.compactMap(\.follower).forEach(tell)
    }

    // MARK: Accounts

    public var freshState: LearnerState { LearnerState(firstPackId: library.packs[0].id) }

    /// Takes over someone's study state, after signing in or out.
    func adopt(_ state: LearnerState, uid: String?) {
        let old = self.uid == uid ? nil : store
        if old != nil { store = makeStore(uid) }
        self.uid = uid
        replace(isSomeoneElse: true) { $0 = state }
        // The new file must be there before the old one goes.
        store?.flush()
        old?.delete()
    }

    /// Takes in what other devices changed.
    public func replaceState(_ new: LearnerState) { replace { $0 = new } }
}

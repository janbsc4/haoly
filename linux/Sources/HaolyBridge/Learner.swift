import Foundation
import HaolyCore

/// Who is studying: their progress and the session on screen. The Mac app keeps these in
/// `Learner` and `StudyModel`; there can be several windows there, and here there is one.
final class Learner: StudyOwner {
    /// The session before an action, with what the action changed in the learner's state.
    private struct Moment {
        let session: StudySession
        var answer: LearnerState.SavedAnswer?
        var favorite: Card?
    }

    private static let undoLevels = 50

    let library: Library
    let directory: URL
    let units: [StudyUnit]
    private let search: CardSearch
    private var store: LearnerStore
    /// Whose state this is, or nil for a guest.
    private(set) var uid: String?
    private(set) var state: LearnerState
    private(set) var session: StudySession
    /// Counts the cards shown, so that the interface can tell a new card from a changed one.
    private(set) var presentation = 0
    private(set) var filter = CardFilter()
    /// The cards that pass `filter`, or nil when it is empty.
    private var matching: Set<String>?
    var savingFailed = false
    var locale: AppLocale {
        didSet { matching = search.matches(filter, locale: locale) }
    }
    private var undone: [Moment] = []
    private var done: [Moment] = []
    /// Called when the learner changed something, so that it can be sent to their account.
    var onChange: (() -> Void)?

    init(content: URL, directory: URL, uid: String?, locale: AppLocale) throws {
        library = try Library(contentsOf: content.appending(path: "library.json"))
        search = try CardSearch(contentsOf: content.appending(path: "search.json"), cards: library.cards)
        units = StudyRules.createStudyUnits(library.cards)
        self.directory = directory
        self.locale = locale
        store = Self.store(directory, uid)
        var saved = store.load()
        self.uid = uid
        if uid != nil, saved == nil {
            // Without its file the account has to be read again, which takes signing in.
            store = Self.store(directory, nil)
            saved = store.load()
            self.uid = nil
        }
        let state = saved ?? LearnerState(firstPackId: library.packs[0].id)
        self.state = state
        session = StudySession(units: units, state: state, now: Self.now, random: Self.random)
    }

    private static func store(_ directory: URL, _ uid: String?) -> LearnerStore {
        LearnerStore(directory: directory, uid: uid) {
            Task { @MainActor in
                Bridge.shared?.learner.savingFailed = true
                Bridge.shared?.changed()
            }
        }
    }

    static var now: Int { Int(Date.now.timeIntervalSince1970 * 1000) }
    static func random() -> Double { .random(in: 0..<1) }

    var freshState: LearnerState { LearnerState(firstPackId: library.packs[0].id) }
    func count(_ view: StudyView) -> Int { state.count(units, view: view, matching: matching) }

    // MARK: Moving around

    func show(_ view: StudyView) {
        if view != session.view { startSession(view) }
    }

    func apply(_ filter: CardFilter) {
        guard filter != self.filter else { return }
        self.filter = filter
        matching = search.matches(filter, locale: locale)
        startSession(session.view)
    }

    /// Finds a card that Léi used, in the view that has it.
    func review(_ cardId: String) {
        guard let card = library.cards.first(where: { $0.id == cardId }) else { return }
        let isLearning = units.contains { $0.card.id == cardId && state.progress[$0.key]?.status == .learning }
        show(isLearning ? .study : .mastered)
        apply(CardFilter(query: card.word.hanzi.text))
    }

    func restart() { startSession(session.view) }

    private func startSession(_ view: StudyView) {
        session = StudySession(
            view: view, units: units, state: state, matching: matching, now: Self.now, random: Self.random
        )
        presentation += 1
        forgetUndo()
    }

    // MARK: Studying

    func reveal() { session.reveal() }

    func choose(_ choice: StudySession.Choice) {
        guard session.isRevealed, choice != .missed || session.offersMissed, let unit = session.current else { return }
        remember(Moment(session: session, answer: state.savedAnswer(unit.key)))
        change { session.choose(choice, state: &$0, now: Self.now) }
        presentation += 1
    }

    func skip() {
        guard session.offersSkip, session.current != nil else { return }
        remember(Moment(session: session))
        session.skip(state)
        presentation += 1
    }

    func toggleFavorite() {
        guard let card = session.current?.card else { return }
        remember(Moment(session: session, favorite: card))
        change { $0.toggleFavorite(card, now: Self.now) }
        if session.leaveCardOutsideView(state) { presentation += 1 }
    }

    func open(_ packId: String) {
        guard library.packs.contains(where: { $0.id == packId }) else { return }
        change { $0.openPack(packId, now: Self.now) }
    }

    // MARK: Undo

    var canUndo: Bool { !done.isEmpty }
    var canRedo: Bool { !undone.isEmpty }

    func undo() { goBack(from: &done, to: &undone) }
    func redo() { goBack(from: &undone, to: &done) }

    private func remember(_ moment: Moment) {
        done = (done + [moment]).suffix(Self.undoLevels)
        undone = []
    }

    private func forgetUndo() {
        done = []
        undone = []
    }

    private func goBack(from: inout [Moment], to: inout [Moment]) {
        guard let moment = from.popLast() else { return }
        to.append(Moment(
            session: session, answer: moment.answer.map { state.savedAnswer($0.unitKey) }, favorite: moment.favorite
        ))
        session = moment.session
        if let answer = moment.answer { change { $0.restore(answer) } }
        if let card = moment.favorite { change { $0.toggleFavorite(card, now: Self.now) } }
        presentation += 1
    }

    // MARK: Changing what is saved

    /// Saves what `change` did, and sends it to the account.
    private func change(_ change: (inout LearnerState) -> Void) {
        replace(change)
        onChange?()
    }

    private func replace(isSomeoneElse: Bool = false, _ change: (inout LearnerState) -> Void) {
        let (resetAt, packs) = (state.resetAt, state.openPackIds)
        // `change` may read `state`, so it works on a copy.
        var changed = state
        change(&changed)
        state = changed
        store.save(state)
        if isSomeoneElse || state.resetAt != resetAt { return restart() }
        follow(opened: Set(state.openPackIds).subtracting(packs))
    }

    /// Takes in newly opened packs without interrupting the session.
    private func follow(opened: Set<String>) {
        if session.queue.isEmpty {
            if count(session.view) > 0 { restart() }
        } else if !opened.isEmpty, session.view == .study {
            let wasCompleted = session.current == nil
            session.add(units.filter {
                opened.contains($0.card.packId) && state.progress[$0.key]?.status != .known
                    && matching?.contains($0.card.id) ?? true
            }, random: Self.random)
            // An earlier session would not have the new cards.
            forgetUndo()
            if wasCompleted { presentation += 1 }
        }
    }

    // MARK: Accounts

    /// Takes in what other devices changed.
    func replaceState(_ new: LearnerState) { replace { $0 = new } }

    func startOver() { change { $0.reset(firstPackId: library.packs[0].id, now: Self.now) } }

    /// Takes over someone's study state, after signing in or out.
    func adopt(_ state: LearnerState, uid: String?) {
        let old = self.uid == uid ? nil : store
        if old != nil { store = Self.store(directory, uid) }
        self.uid = uid
        replace(isSomeoneElse: true) { $0 = state }
        // The new file must be there before the old one goes.
        store.flush()
        old?.delete()
    }

    func finishSaving() { store.flush() }
}

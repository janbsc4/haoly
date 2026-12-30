import Observation

/// The Study Session on screen and the filter it was made with. It keeps going while the
/// learner opens packs or another device sends its changes.
@MainActor @Observable public final class SessionModel: LearnerFollower {
    /// Where the session was before an action, and what the action changed about the learner.
    public struct Moment: Sendable {
        fileprivate let session: StudySession
        fileprivate var answer: LearnerState.SavedAnswer?
        fileprivate var favorite: Card?
    }

    @ObservationIgnored public let learner: LearnerModel
    public private(set) var session: StudySession
    /// Counts the cards shown, so that the interface can tell a new card from a changed one.
    public private(set) var presentation = 0
    public private(set) var filter = CardFilter()
    /// The cards that pass `filter`, or nil when it is empty.
    @ObservationIgnored private var matching: Set<String>?
    /// Called when the session no longer fits the moments given out before.
    @ObservationIgnored public var onForgetUndo: (() -> Void)?

    public init(learner: LearnerModel, view: StudyView = .study) {
        self.learner = learner
        session = StudySession(
            view: view, units: learner.units, state: learner.state, now: LearnerModel.now, random: Self.random
        )
        learner.follow(self)
    }

    private var state: LearnerState { learner.state }
    private nonisolated static func random() -> Double { .random(in: 0..<1) }

    /// How many cards a view offers under the current filter.
    public func count(_ view: StudyView) -> Int { state.count(learner.units, view: view, matching: matching) }

    // MARK: Moving around

    public func show(_ view: StudyView) {
        if view != session.view { start(view) }
    }

    /// Comes back to a session left for another view.
    public func resume(_ session: StudySession) {
        self.session = session
        presentation += 1
    }

    public func apply(_ filter: CardFilter) {
        guard filter != self.filter else { return }
        self.filter = filter
        matching = learner.matches(filter)
        restart()
    }

    /// Finds a card that Léi used, in the view that has it.
    public func review(_ card: Card) {
        show(viewToReview(card))
        apply(CardFilter(query: card.word.hanzi.text))
    }

    /// Study while any of the card's directions is still being learned.
    public func viewToReview(_ card: Card) -> StudyView {
        learner.units.contains { $0.card.id == card.id && state.progress[$0.key]?.status == .learning }
            ? .study : .mastered
    }

    public func restart() { start(session.view) }

    private func start(_ view: StudyView) {
        session = StudySession(
            view: view, units: learner.units, state: state, matching: matching, now: LearnerModel.now,
            random: Self.random
        )
        presentation += 1
        onForgetUndo?()
    }

    // MARK: Studying

    // Each action returns the moment before it, to go back to, or nil when it did nothing.

    public func reveal() { session.reveal() }

    public func offers(_ choice: StudySession.Choice) -> Bool { session.offers(choice, state) }

    /// Whether `primary` now moves the current card to Mastered by itself.
    public var isAboutToMaster: Bool { offers(.primary) && session.isAboutToMaster(state, now: LearnerModel.now) }

    public func choose(_ choice: StudySession.Choice) -> Moment? {
        guard offers(choice) else { return nil }
        return answer { session.choose(choice, state: &$0, now: LearnerModel.now) }
    }

    /// Moves the current card between Study and Mastered, also before the answer is shown.
    public func moveCard() -> Moment? { answer { session.moveCard(state: &$0, now: LearnerModel.now) } }

    private func answer(_ change: (inout LearnerState) -> Void) -> Moment? {
        guard let unit = session.current else { return nil }
        let before = Moment(session: session, answer: state.savedAnswer(unit.key))
        learner.change(change)
        presentation += 1
        return before
    }

    public func skip() -> Moment? {
        guard session.offersSkip, session.current != nil else { return nil }
        let before = Moment(session: session)
        session.skip(state)
        presentation += 1
        return before
    }

    public func toggleFavorite() -> Moment? {
        guard let card = session.current?.card else { return nil }
        let before = Moment(session: session, favorite: card)
        learner.change { $0.toggleFavorite(card, now: LearnerModel.now) }
        if session.leaveCardOutsideView(state) { presentation += 1 }
        return before
    }

    /// Goes back to before an action, and returns where it came from, to do the action again.
    public func goBack(to moment: Moment) -> Moment {
        let now = Moment(
            session: session, answer: moment.answer.map { state.savedAnswer($0.unitKey) }, favorite: moment.favorite
        )
        session = moment.session
        if let answer = moment.answer { learner.change { $0.restore(answer) } }
        if let card = moment.favorite { learner.change { $0.toggleFavorite(card, now: LearnerModel.now) } }
        presentation += 1
        return now
    }

    // MARK: Changes from elsewhere

    /// Follows a change made here, in another window or on another device, without
    /// interrupting the session.
    public func learnerChanged(opened: Set<String>, startedOver: Bool) {
        if startedOver { return restart() }
        if session.queue.isEmpty {
            if count(session.view) > 0 { restart() }
        } else if !opened.isEmpty, session.view == .study {
            let wasCompleted = session.current == nil
            session.add(learner.units.filter {
                opened.contains($0.card.packId) && !state.isKnown($0) && matching?.contains($0.card.id) ?? true
            }, random: Self.random)
            // An earlier session would not have the new cards.
            onForgetUndo?()
            if wasCompleted { presentation += 1 }
        }
    }

    public func languageChanged() { matching = learner.matches(filter) }
}

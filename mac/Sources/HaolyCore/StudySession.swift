import Foundation

public struct SessionTally: Equatable, Sendable {
    public var primary = 0
    public var secondary = 0
    public var skipped = 0
    /// Sprinkled reviews confirmed as still known.
    public var reviewed = 0
}

/// One pass through the cards of a view, following `src/lib/studySession.ts`.
public struct StudySession: Sendable {
    /// What the learner says after seeing the answer. `primary` leaves the card
    /// where it is, unless that recall masters it, and `secondary` moves it between
    /// Study and Mastered. Saying that a card is known already needs no answer.
    public enum Choice: Sendable {
        case missed, primary, secondary
    }

    /// What `primary` means for the current card, which names its button.
    public enum Primary: Sendable {
        case recalled, stillKnown, `continue`
    }

    public let view: StudyView
    public private(set) var queue: [StudyUnit]
    public private(set) var index = 0
    public private(set) var isRevealed = false
    public private(set) var isCompleted = false
    public private(set) var tally = SessionTally()
    private var reviewKeys: Set<String> = []
    private var relearnCounts: [String: Int] = [:]

    /// `matching` holds the cards that pass the filters, or nil when there are none.
    public init(
        view: StudyView = .study, units: [StudyUnit], state: LearnerState, matching: Set<String>? = nil, now: Int,
        random: StudyRules.Random
    ) {
        self.view = view
        let visible = state.visibleUnits(units, view: view, matching: matching)
        if view == .study {
            (queue, reviewKeys) = StudyRules.studySessionQueue(
                regular: visible, units: units, progress: state.progress, matching: matching, now: now, random: random
            )
        } else {
            queue = StudyRules.shuffle(visible, random: random)
        }
    }

    public var current: StudyUnit? {
        isCompleted || index >= queue.count ? nil : queue[index]
    }

    public var isReview: Bool {
        current.map { reviewKeys.contains($0.key) } ?? false
    }

    public var offersMissed: Bool { view == .study && !isReview }
    public var offersSkip: Bool { view == .study }
    public var primary: Primary { isReview ? .stillKnown : view == .study ? .recalled : .continue }

    /// Whether the current card counts as mastered, so `secondary` sends it back to Study.
    public func isMastered(in state: LearnerState) -> Bool {
        isReview || view == .mastered || (view == .favorites && current.map(state.isKnown) ?? false)
    }

    public mutating func reveal() {
        guard current != nil else { return }
        isRevealed = true
    }

    /// Whether `primary` is the last recall that the current card needs, so that it moves to Mastered by itself.
    public func isAboutToMaster(_ state: LearnerState, now: Int) -> Bool {
        guard let current, primary == .recalled else { return false }
        return StudyRules.earnsMastery(state.progress[current.key], today: StudyDays.localDay(now))
    }

    /// Whether the current card offers `choice`, which most only do once its answer is shown.
    public func offers(_ choice: Choice, _ state: LearnerState) -> Bool {
        guard current != nil else { return false }
        return switch choice {
        case .missed: isRevealed && offersMissed
        case .primary: isRevealed
        case .secondary: isRevealed || !isMastered(in: state)
        }
    }

    /// Saves the answer in `state` and moves on. Does nothing when the card does not offer it.
    @discardableResult
    public mutating func choose(_ choice: Choice, state: inout LearnerState, now: Int) -> Bool {
        guard offers(choice, state) else { return false }
        answer(choice, state: &state, now: now)
        return true
    }

    /// Whether the current card can be moved to a view that it is not in yet.
    public func canMoveCard(to view: StudyView, _ state: LearnerState) -> Bool {
        guard let current else { return false }
        return switch view {
        case .study: isMastered(in: state)
        case .mastered: !isMastered(in: state)
        case .favorites: !state.isFavorite(current.card)
        }
    }

    /// Moves the current card between Study and Mastered, also before the answer is shown.
    public mutating func moveCard(state: inout LearnerState, now: Int) {
        if current != nil { answer(.secondary, state: &state, now: now) }
    }

    private mutating func answer(_ choice: Choice, state: inout LearnerState, now: Int) {
        guard let unit = current else { return }
        let review = isReview
        let isMastered = isMastered(in: state)
        let earnedMastery = choice == .primary && isAboutToMaster(state, now: now)
        let becomesKnown = earnedMastery || (choice == .missed ? false : isMastered == (choice == .primary))
        let missed = choice == .missed || (isMastered && choice == .secondary)
        state.record(
            unit, status: becomesKnown ? .known : .learning,
            // Neither leafing through favorites nor moving a card before seeing its answer
            // says how hard it is.
            outcome: view == .favorites || !isRevealed ? nil : missed ? .missed : .recalled, now: now
        )

        switch (review, choice) {
        case (true, .primary): tally.reviewed += 1
        case (false, .secondary): tally.secondary += 1
        case _ where earnedMastery: tally.secondary += 1
        default: tally.primary += 1
        }
        if review, !becomesKnown { reviewKeys.remove(unit.key) }

        let relearns = relearnCounts[unit.key, default: 0]
        if missed, view == .study, relearns < StudyRules.maxRelearnsPerSession,
           let longer = StudyRules.requeueMissedUnit(queue, currentIndex: index, unit: unit) {
            queue = longer
            relearnCounts[unit.key] = relearns + 1
        }
        advance(state)
    }

    public mutating func skip(_ state: LearnerState) {
        guard current != nil, offersSkip else { return }
        tally.skipped += 1
        advance(state)
    }

    /// Mixes a newly opened pack into the cards still ahead.
    public mutating func add(_ additions: [StudyUnit], random: StudyRules.Random) {
        let queued = Set(queue.map(\.key))
        let new = additions.filter { !queued.contains($0.key) }
        guard view == .study, !new.isEmpty else { return }
        if isCompleted {
            index = queue.count
            isCompleted = false
            isRevealed = false
        }
        queue = StudyRules.reshuffleStudyQueueAfterPackOpening(
            queue, currentIndex: index, additions: new, random: random
        )
    }

    /// Moves on when the current card has left the view, for example after its
    /// star was taken away. Returns whether it did.
    @discardableResult
    public mutating func leaveCardOutsideView(_ state: LearnerState) -> Bool {
        guard let current, !belongs(current, state) else { return false }
        if view == .favorites, !queue.contains(where: { belongs($0, state) }) {
            queue = []
            index = 0
            isRevealed = false
        } else {
            advance(state)
        }
        return true
    }

    /// The session as it will be once the current card is answered, unless the answer changes the queue.
    public func afterCurrentCard(_ state: LearnerState) -> StudySession {
        var next = self
        next.advance(state)
        return next
    }

    private func belongs(_ unit: StudyUnit, _ state: LearnerState) -> Bool {
        reviewKeys.contains(unit.key)
            || StudyRules.unitBelongsToView(unit, view, progress: state.progress, favorites: state.favorites)
    }

    private mutating func advance(_ state: LearnerState) {
        isRevealed = false
        index += 1
        // A repeat of a card mastered earlier in this session no longer belongs here.
        while index < queue.count, !belongs(queue[index], state) { index += 1 }
        isCompleted = index >= queue.count
    }
}

extension LearnerState {
    func isKnown(_ unit: StudyUnit) -> Bool { progress[unit.key]?.status == .known }

    func visibleUnits(_ units: [StudyUnit], view: StudyView, matching: Set<String>?) -> [StudyUnit] {
        StudyRules.visibleUnits(
            units, view: view, progress: progress, favorites: favorites, openPackIds: Set(openPackIds),
            matching: matching
        )
    }

    /// How many units a view offers now.
    public func count(_ units: [StudyUnit], view: StudyView, matching: Set<String>?) -> Int {
        visibleUnits(units, view: view, matching: matching).count
    }

    /// The next pack to suggest, once most of the open cards are mastered.
    public func suggestedPack(_ packs: [Pack], units: [StudyUnit]) -> Pack? {
        let open = Set(openPackIds)
        guard let next = packs.first(where: { !open.contains($0.id) }),
              StudyRules.packOpeningThresholdReached(units, openPackIds: open, progress: progress) else { return nil }
        return next
    }
}

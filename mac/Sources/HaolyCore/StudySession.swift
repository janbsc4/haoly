import Foundation

public struct SessionTally: Equatable, Sendable {
    public var primary = 0
    public var secondary = 0
    public var skipped = 0
    /// Sprinkled reviews confirmed as still known.
    public var reviewed = 0
}

/// One pass through the Study queue, following `FlashcardApp.tsx`.
public struct StudySession: Sendable {
    /// What the learner says after seeing the answer. For a review, `primary`
    /// keeps the card mastered and `secondary` sends it back to Study.
    public enum Choice: Sendable {
        case missed, primary, secondary
    }

    public private(set) var queue: [StudyUnit]
    public private(set) var index = 0
    public private(set) var isRevealed = false
    public private(set) var isCompleted = false
    public private(set) var tally = SessionTally()
    private var reviewKeys: Set<String>
    private var relearnCounts: [String: Int] = [:]

    public init(units: [StudyUnit], state: LearnerState, now: Int, random: StudyRules.Random) {
        (queue, reviewKeys) = StudyRules.studySessionQueue(
            regular: StudyRules.studyUnits(units, progress: state.progress, openPackIds: Set(state.openPackIds)),
            units: units, progress: state.progress, now: now, random: random
        )
    }

    public var current: StudyUnit? {
        isCompleted || index >= queue.count ? nil : queue[index]
    }

    public var isReview: Bool {
        current.map { reviewKeys.contains($0.key) } ?? false
    }

    public mutating func reveal() {
        guard current != nil else { return }
        isRevealed = true
    }

    /// Saves the answer in `state` and moves on. Does nothing before the answer is shown.
    @discardableResult
    public mutating func choose(_ choice: Choice, state: inout LearnerState, now: Int) -> Bool {
        guard isRevealed, let unit = current else { return false }
        let review = isReview
        // A review offers two answers, so there is no separate "missed".
        if review, choice == .missed { return false }

        let staysKnown = review ? choice == .primary : choice == .secondary
        let missed = review ? choice == .secondary : choice == .missed
        state.record(unit, status: staysKnown ? .known : .learning, outcome: missed ? .missed : .recalled, now: now)

        switch (review, choice) {
        case (true, .primary): tally.reviewed += 1
        case (false, .secondary): tally.secondary += 1
        default: tally.primary += 1
        }
        if review, !staysKnown { reviewKeys.remove(unit.key) }

        let relearns = relearnCounts[unit.key, default: 0]
        if missed, relearns < StudyRules.maxRelearnsPerSession,
           let longer = StudyRules.requeueMissedUnit(queue, currentIndex: index, unit: unit) {
            queue = longer
            relearnCounts[unit.key] = relearns + 1
        }
        advance(progress: state.progress)
        return true
    }

    public mutating func skip(progress: ProgressMap) {
        guard current != nil else { return }
        tally.skipped += 1
        advance(progress: progress)
    }

    /// Mixes a newly opened pack into the cards still ahead.
    public mutating func add(_ additions: [StudyUnit], random: StudyRules.Random) {
        let queued = Set(queue.map(\.key))
        let new = additions.filter { !queued.contains($0.key) }
        guard !new.isEmpty else { return }
        if isCompleted {
            index = queue.count
            isCompleted = false
            isRevealed = false
        }
        queue = StudyRules.reshuffleStudyQueueAfterPackOpening(
            queue, currentIndex: index, additions: new, random: random
        )
    }

    private mutating func advance(progress: ProgressMap) {
        isRevealed = false
        index += 1
        // A repeat of a card mastered earlier in this session no longer belongs here.
        while index < queue.count, !reviewKeys.contains(queue[index].key),
              progress[queue[index].key]?.status == .known {
            index += 1
        }
        isCompleted = index >= queue.count
    }
}

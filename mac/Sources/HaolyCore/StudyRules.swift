import Foundation

/// The study rules of `src/lib/study.ts`, kept name for name. `StudyRulesTests`
/// replays answers exported from the TypeScript, so change that file first.
public enum StudyRules {
    /// Draws a number in 0..<1.
    public typealias Random = () -> Double

    static let millisecondsPerDay = 24 * 60 * 60 * 1000
    static let reviewIntervalDays = [3, 7, 14, 30, 60, 120, 240]
    static let maxReviewStage = reviewIntervalDays.count - 1
    static let reviewSpacing = 4
    static let maxReviewsPerSession = 10
    static let maxCountedLapses = 5
    static let maxCountedStreak = 3
    static let maxStoredCount = 999
    static let relearnGap = 3
    static let maxRelearnsPerSession = 2

    public static func createStudyUnits(_ cards: [Card]) -> [StudyUnit] {
        cards.flatMap { card -> [StudyUnit] in
            let directions: [Direction] = card.kind == .concept ? [.concept] : [.hanziToMeaning, .meaningToHanzi]
            return directions.map { StudyUnit(card: card, direction: $0) }
        }
    }

    /// Unseen units from Open Packs and every unit still being learned.
    static func studyUnits(_ units: [StudyUnit], progress: ProgressMap, openPackIds: Set<String>) -> [StudyUnit] {
        units.filter { unit in
            switch progress[unit.key]?.status {
            case .known: false
            case .learning: true
            case nil: openPackIds.contains(unit.card.packId)
            }
        }
    }

    // MARK: Spaced review

    static func reviewInterval(_ entry: ProgressEntry) -> Int {
        reviewIntervalDays[min(entry.reviewStage ?? 0, maxReviewStage)] * millisecondsPerDay
    }

    static func isReviewDue(_ entry: ProgressEntry?, now: Int) -> Bool {
        guard let entry, entry.status == .known else { return false }
        return entry.clientUpdatedAt + reviewInterval(entry) <= now
    }

    static func nextReviewStage(_ previous: ProgressEntry?, status: ProgressStatus, now: Int) -> Int {
        guard status == .known, let previous, previous.status == .known else { return 0 }
        let stage = previous.reviewStage ?? 0
        return isReviewDue(previous, now: now) ? min(stage + 1, maxReviewStage) : stage
    }

    /// Due mastered units, most overdue relative to their interval first.
    static func dueReviewUnits(_ units: [StudyUnit], progress: ProgressMap, now: Int) -> [StudyUnit] {
        let due = units.compactMap { unit -> (item: StudyUnit, rank: Double)? in
            guard let entry = progress[unit.key], isReviewDue(entry, now: now) else { return nil }
            return (unit, Double(now - entry.clientUpdatedAt) / Double(reviewInterval(entry)))
        }
        return sortedDescending(due)
    }

    static func sprinkleReviews<T>(_ regular: [T], _ reviews: [T]) -> [T] {
        let slots = regular.isEmpty ? maxReviewsPerSession : max(1, regular.count / reviewSpacing)
        var chosen = reviews.prefix(min(slots, maxReviewsPerSession))
        if regular.isEmpty { return Array(chosen) }

        var result: [T] = []
        result.reserveCapacity(regular.count + chosen.count)
        for (index, unit) in regular.enumerated() {
            result.append(unit)
            if (index + 1).isMultiple(of: reviewSpacing), let review = chosen.popFirst() {
                result.append(review)
            }
        }
        return result + chosen
    }

    // MARK: Difficulty

    static func nextRecallStats(_ previous: ProgressEntry?, outcome: RecallOutcome?) -> (lapses: Int, streak: Int) {
        let lapses = previous?.lapses ?? 0
        let streak = previous?.streak ?? 0
        return switch outcome {
        case .missed: (min(lapses + 1, maxStoredCount), 0)
        case .recalled: (lapses, min(streak + 1, maxStoredCount))
        case nil: (lapses, streak)
        }
    }

    static func difficultyWeight(_ entry: ProgressEntry?) -> Double {
        let lapses = min(entry?.lapses ?? 0, maxCountedLapses)
        let streak = min(entry?.streak ?? 0, maxCountedStreak)
        return Double(1 + lapses) / Double(1 << streak)
    }

    static func weightedShuffle<T>(_ items: [T], weight: (T) -> Double, random: Random) -> [T] {
        sortedDescending(items.map { (item: $0, rank: pow(random(), 1 / weight($0))) })
    }

    // MARK: Queue

    static func studySessionQueue(
        regular: [StudyUnit], units: [StudyUnit], progress: ProgressMap, now: Int, random: Random
    ) -> (queue: [StudyUnit], reviewKeys: Set<String>) {
        let queue = sprinkleReviews(
            weightedShuffle(regular, weight: { difficultyWeight(progress[$0.key]) }, random: random),
            dueReviewUnits(units, progress: progress, now: now)
        )
        let regularKeys = Set(regular.map(\.key))
        return (queue, Set(queue.map(\.key)).subtracting(regularKeys))
    }

    static func shuffle<T>(_ items: [T], random: Random) -> [T] {
        var result = items
        for index in result.indices.dropFirst().reversed() {
            result.swapAt(index, Int(random() * Double(index + 1)))
        }
        return result
    }

    static func reshuffleStudyQueueAfterPackOpening<T>(
        _ queue: [T], currentIndex: Int, additions: [T], random: Random
    ) -> [T] {
        let preserved = min(max(currentIndex + 1, 0), queue.count)
        return queue[..<preserved] + shuffle(queue[preserved...] + additions, random: random)
    }

    /// The queue with a missed unit queued again a few cards ahead, or nil on the last card.
    static func requeueMissedUnit<T>(_ queue: [T], currentIndex: Int, unit: T) -> [T]? {
        guard currentIndex + 1 < queue.count else { return nil }
        var result = queue
        result.insert(unit, at: min(currentIndex + 1 + relearnGap, queue.count))
        return result
    }

    static func nextClientTimestamp(_ previous: Int?, now: Int) -> Int {
        max(now, (previous ?? 0) + 1)
    }

    /// Highest rank first, keeping the original order between equals as JavaScript's sort does.
    private static func sortedDescending<T>(_ ranked: [(item: T, rank: Double)]) -> [T] {
        ranked.enumerated()
            .sorted { ($0.element.rank, $1.offset) > ($1.element.rank, $0.offset) }
            .map(\.element.item)
    }
}

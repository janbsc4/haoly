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
    /// A unit recalled on this many different days, with no miss in between, is mastered.
    static let masteryDays = 3

    public static func createStudyUnits(_ cards: [Card]) -> [StudyUnit] {
        cards.flatMap { card -> [StudyUnit] in
            let directions: [Direction] = card.kind == .concept ? [.concept] : [.hanziToMeaning, .meaningToHanzi]
            return directions.map { StudyUnit(card: card, direction: $0) }
        }
    }

    static func unitBelongsToView(
        _ unit: StudyUnit, _ view: StudyView, progress: ProgressMap, favorites: FavoriteMap
    ) -> Bool {
        switch view {
        case .study: progress[unit.key]?.status != .known
        case .mastered: progress[unit.key]?.status == .known
        case .favorites: favorites[unit.card.id]?.favorite ?? false
        }
    }

    /// The units a view offers. Study shows unseen units only from Open Packs.
    /// `matching` holds the cards that pass the filters, or nil when there are none.
    static func visibleUnits(
        _ units: [StudyUnit], view: StudyView, progress: ProgressMap, favorites: FavoriteMap,
        openPackIds: Set<String>, matching: Set<String>?
    ) -> [StudyUnit] {
        units.filter { unit in
            unitBelongsToView(unit, view, progress: progress, favorites: favorites)
                && (view != .study || openPackIds.contains(unit.card.packId) || progress[unit.key] != nil)
                && matching?.contains(unit.card.id) ?? true
        }
    }

    /// Whether most of the open cards are mastered, so another pack is worth suggesting.
    static func packOpeningThresholdReached(
        _ units: [StudyUnit], openPackIds: Set<String>, progress: ProgressMap
    ) -> Bool {
        let open = units.filter { openPackIds.contains($0.card.packId) }
        let mastered = open.count { progress[$0.key]?.status == .known }
        return !open.isEmpty && Double(mastered) / Double(open.count) >= 0.8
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
    static func dueReviewUnits(
        _ units: [StudyUnit], progress: ProgressMap, matching: Set<String>?, now: Int
    ) -> [StudyUnit] {
        let due = units.compactMap { unit -> (item: StudyUnit, rank: Double)? in
            guard let entry = progress[unit.key], isReviewDue(entry, now: now),
                  matching?.contains(unit.card.id) ?? true else { return nil }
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

    /// The days that count toward mastery after answering on `today`. Recalls on one day count once.
    static func nextRecallDays(_ previous: ProgressEntry?, outcome: RecallOutcome?, today: String) -> [String] {
        let days = previous?.recallDays ?? []
        return switch outcome {
        case .missed: []
        case .recalled where !days.contains(today): days + [today]
        case .recalled, nil: days
        }
    }

    /// Whether recalling a unit on `today` masters it.
    static func earnsMastery(_ previous: ProgressEntry?, today: String) -> Bool {
        nextRecallDays(previous, outcome: .recalled, today: today).count >= masteryDays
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
        regular: [StudyUnit], units: [StudyUnit], progress: ProgressMap, matching: Set<String>?, now: Int,
        random: Random
    ) -> (queue: [StudyUnit], reviewKeys: Set<String>) {
        let queue = sprinkleReviews(
            weightedShuffle(regular, weight: { difficultyWeight(progress[$0.key]) }, random: random),
            dueReviewUnits(units, progress: progress, matching: matching, now: now)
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

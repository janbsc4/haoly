import Foundation

/// The numbers behind the stats screen: a port of `src/lib/stats.ts`. `StatsTests`
/// replays answers exported from the TypeScript, so change that file first.
public struct Stats: Equatable, Sendable {
    /// In days, all whole weeks.
    public enum Range: Int, CaseIterable, Codable, Sendable {
        case fourWeeks = 28
        case threeMonths = 91
        case sixMonths = 182
    }

    public struct Point: Equatable, Sendable, Decodable {
        public let day: String
        public let mastered: Int
        public let learning: Int
    }

    public struct Week: Equatable, Sendable, Decodable {
        /// The last of its seven days.
        public let end: String
        public let answered: Int
        /// Percentage of answers remembered, or nil with too few to say.
        public let remembered: Int?
    }

    public let curve: [Point]
    public let weeks: [Week]
    /// Units mastered since the curve began.
    public let gained: Int
    /// The first recorded day, when the curve before it is an estimate.
    public let estimatedBefore: String?

    /// With fewer answers than this in a week, one miss would swing the share too far to mean anything.
    private static let minAnswersForShare = 5

    public init(progress: ProgressMap, studyDays: StudyDayMap, today: String, now: Int, range: Range) {
        let known = KnownDays(progress: progress, studyDays: studyDays, today: today, now: now)
        let step = range == .fourWeeks ? 1 : 7
        curve = stride(from: -range.rawValue, through: 0, by: step).map { known.point(on: StudyDays.addDays(today, $0)) }

        weeks = (1...range.rawValue / 7).map { week in
            let end = StudyDays.addDays(today, 7 * week - range.rawValue)
            let start = StudyDays.addDays(end, -6)
            let days = studyDays.values.filter { start <= $0.day && $0.day <= end }
            let recalled = days.map(\.recalled).reduce(0, +)
            let rated = days.map(\.missed).reduce(recalled, +)
            return Week(
                end: end, answered: days.map(\.answered).reduce(0, +),
                remembered: rated < Self.minAnswersForShare
                    ? nil : Int((Double(100 * recalled) / Double(rated)).rounded())
            )
        }

        gained = curve[curve.count - 1].mastered - curve[0].mastered
        let isEstimated = curve.contains { $0.day < known.firstRecorded && $0.mastered + $0.learning > 0 }
        estimatedBefore = isEstimated ? known.firstRecorded : nil
    }

    /// The shortest range that reaches back to the learner's first cards.
    public static func firstRange(progress: ProgressMap, studyDays: StudyDayMap, today: String, now: Int) -> Range {
        let all = Stats(progress: progress, studyDays: studyDays, today: today, now: now, range: .sixMonths)
        let first = all.curve.first { $0.mastered + $0.learning > 0 }?.day ?? today
        let age = StudyDays.distance(from: first, to: today)
        return Range.allCases.first { age < $0.rawValue } ?? .sixMonths
    }

    /// Round grid lines from 0 to just above `highest`, at most five apart.
    public static func axisTicks(_ highest: Int) -> [Int] {
        let wanted = Double(max(highest, 5)) / 5
        let power = pow(10, floor(log10(wanted)))
        let step = Int([1, 2, 5, 10].map { $0 * power }.first { $0 >= wanted } ?? 10 * power)
        return (0...Int((Double(max(highest, 5)) / Double(step)).rounded(.up))).map { $0 * step }
    }
}

/// One point per known day, oldest first, ending today with what is saved now.
private struct KnownDays {
    private struct Known {
        let day: String
        let mastered, learning: Int
        let isEstimated: Bool
    }

    let firstRecorded: String
    private let points: [Known]

    init(progress: ProgressMap, studyDays: StudyDayMap, today: String, now: Int) {
        let past = studyDays.values.filter { $0.day < today }
        // Two devices on one day: the one used last knows best.
        let recorded = Dictionary(
            past.filter { $0.source != StudyDays.estimateSource }.map { ($0.day, $0) },
            uniquingKeysWith: { $1.clientUpdatedAt > $0.clientUpdatedAt ? $1 : $0 }
        )
        let firstRecorded = recorded.keys.min() ?? today
        // Before anything is recorded the estimate is only shown, not kept.
        let isNew = past.isEmpty && !studyDays.values.contains { $0.source != StudyDays.estimateSource && $0.day == today }
        let estimates = isNew
            ? Array(StudyDays.estimate(progress, today: today, now: now, resetAt: 0).values)
            : past.filter { $0.source == StudyDays.estimateSource && $0.day < firstRecorded }
        let totals = StudyDays.totals(progress)
        self.firstRecorded = firstRecorded
        points = (estimates + recorded.values)
            .map {
                Known(
                    day: $0.day, mastered: $0.mastered, learning: $0.learning,
                    isEstimated: $0.source == StudyDays.estimateSource
                )
            }
            .sorted { $0.day < $1.day }
            + [Known(day: today, mastered: totals.mastered, learning: totals.learning, isEstimated: false)]
    }

    /// Nothing changes between two recorded days; between two estimates the curve runs straight.
    func point(on day: String) -> Stats.Point {
        guard let index = points.lastIndex(where: { $0.day <= day }) else {
            return Stats.Point(day: day, mastered: 0, learning: 0)
        }
        let before = points[index]
        guard before.isEstimated, index + 1 < points.count else {
            return Stats.Point(day: day, mastered: before.mastered, learning: before.learning)
        }
        let after = points[index + 1]
        let share = Double(StudyDays.distance(from: before.day, to: day))
            / Double(StudyDays.distance(from: before.day, to: after.day))
        // Halves go up, as in JavaScript.
        let between = { (from: Int, to: Int) in Int((Double(from) + Double(to - from) * share + 0.5).rounded(.down)) }
        return Stats.Point(
            day: day, mastered: between(before.mastered, after.mastered), learning: between(before.learning, after.learning)
        )
    }
}

public struct PackStats: Equatable, Sendable, Decodable, Identifiable {
    public let packId: String
    public let mastered: Int
    public let total: Int

    public var id: String { packId }
    public var isFinished: Bool { mastered == total }
}

extension LearnerState {
    /// The packs a learner is on, the most complete first.
    public func packStats(_ units: [StudyUnit], packs: [Pack]) -> [PackStats] {
        let byPack = Dictionary(grouping: units, by: \.card.packId)
        let stats = packs.compactMap { pack -> PackStats? in
            guard let units = byPack[pack.id] else { return nil }
            let mastered = units.count { progress[$0.key]?.status == .known }
            guard mastered > 0 || openPackIds.contains(pack.id) else { return nil }
            return PackStats(packId: pack.id, mastered: mastered, total: units.count)
        }
        // Swift's sort may swap equals, JavaScript's does not.
        return stats.enumerated()
            .sorted { first, second in
                let (left, right) = (
                    Double(first.element.mastered) / Double(first.element.total),
                    Double(second.element.mastered) / Double(second.element.total)
                )
                return left == right ? first.offset < second.offset : left > right
            }
            .map(\.element)
    }

    public func stats(_ range: Stats.Range, now: Int) -> Stats {
        Stats(progress: progress, studyDays: studyDays, today: StudyDays.localDay(now), now: now, range: range)
    }

    public func firstStatsRange(now: Int) -> Stats.Range {
        Stats.firstRange(progress: progress, studyDays: studyDays, today: StudyDays.localDay(now), now: now)
    }

    public var totals: StudyDays.Totals { StudyDays.totals(progress) }
}

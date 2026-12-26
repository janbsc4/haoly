import Foundation

/// The daily records of `src/lib/studyDays.ts`, kept name for name. `StatsTests` replays
/// answers exported from the TypeScript, so change that file first.
///
/// Progress only keeps the latest state of each unit, so the stats screen needs this as
/// well: one small record per device and day.
public enum StudyDays {
    public struct Totals: Equatable, Sendable {
        public let mastered: Int
        public let learning: Int
    }

    static let estimateSource = "estimate"
    /// The longest range the stats screen shows.
    static let estimatedWeeks = 26

    /// A random name for this device. It says nothing about the learner.
    static func newSource() -> String {
        String((0..<12).map { _ in "abcdefghijklmnopqrstuvwxyz0123456789".randomElement()! })
    }

    // MARK: Days, as YYYY-MM-DD

    private static let calendarDay = Date.ISO8601FormatStyle().year().month().day()

    /// The calendar day where the learner is.
    public static func localDay(_ milliseconds: Int, in timeZone: TimeZone = .current) -> String {
        Date(timeIntervalSince1970: Double(milliseconds) / 1000)
            .formatted(Date.ISO8601FormatStyle(timeZone: timeZone).year().month().day())
    }

    static func isDay(_ text: String) -> Bool {
        (try? Date(text, strategy: calendarDay))?.formatted(calendarDay) == text
    }

    /// Midnight at the start of the day in UTC, which only days are ever compared with.
    public static func date(_ day: String) -> Date { (try? Date(day, strategy: calendarDay)) ?? .distantPast }

    static func addDays(_ day: String, _ count: Int) -> String {
        date(day).addingTimeInterval(Double(count) * 24 * 60 * 60).formatted(calendarDay)
    }

    static func distance(from: String, to: String) -> Int {
        Int((date(to).timeIntervalSince(date(from)) / (24 * 60 * 60)).rounded())
    }

    // MARK: Recording

    /// `progress` must be canonical, or a unit saved under an old name counts twice.
    static func totals(_ progress: ProgressMap) -> Totals { totals(progress.values) }

    private static func totals(_ entries: some Collection<ProgressEntry>) -> Totals {
        let mastered = entries.count { $0.status == .known }
        return Totals(mastered: mastered, learning: entries.count - mastered)
    }

    /// The latest a known unit can have been mastered: each review stage took at least its interval.
    private static func masteredBy(_ entry: ProgressEntry) -> Int {
        let stages = min(entry.reviewStage ?? 0, StudyRules.maxReviewStage)
        let days = StudyRules.reviewIntervalDays.prefix(stages).reduce(0, +)
        return entry.clientUpdatedAt - days * StudyRules.millisecondsPerDay
    }

    /// What the weeks before the first record probably looked like, judging by when each
    /// unit last changed. Kept once, because the same guess made later would lose every
    /// unit reviewed since.
    static func estimate(_ progress: ProgressMap, today: String, now: Int, resetAt: Int) -> StudyDayMap {
        var days: StudyDayMap = [:]
        guard !progress.isEmpty else { return days }
        let since = progress.values.map { (entry: $0, time: $0.status == .known ? masteredBy($0) : $0.clientUpdatedAt) }
        for week in 1...estimatedWeeks {
            let day = addDays(today, -7 * week)
            let until = now - 7 * week * StudyRules.millisecondsPerDay
            let totals = totals(since.filter { $0.time <= until }.map(\.entry))
            let record = StudyDay(
                day: day, source: estimateSource, answered: 0, missed: 0, recalled: 0, mastered: totals.mastered,
                learning: totals.learning,
                // The same on every device, and older than anything recorded.
                clientUpdatedAt: max(Int(date(day).timeIntervalSince1970) * 1000, 0), serverUpdatedAt: nil,
                resetAt: resetAt, schemaVersion: 2
            )
            days[record.key] = record
            if totals.mastered + totals.learning == 0 { break }
        }
        return days
    }

    /// The records an answer changes: today's, and the estimate of the past before the very
    /// first one. `before` and `after` are the progress around the answer.
    static func recordAnswer(
        _ days: StudyDayMap, before: ProgressMap, after: ProgressMap, outcome: RecallOutcome?, source: String,
        today: String, now: Int, resetAt: Int
    ) -> StudyDayMap {
        var changed = days.isEmpty ? estimate(before, today: today, now: now, resetAt: resetAt) : [:]
        let previous = days["\(today)_\(source)"]
        let totals = totals(after)
        let record = StudyDay(
            day: today, source: source,
            answered: (previous?.answered ?? 0) + 1,
            missed: (previous?.missed ?? 0) + (outcome == .missed ? 1 : 0),
            recalled: (previous?.recalled ?? 0) + (outcome == .recalled ? 1 : 0),
            mastered: totals.mastered, learning: totals.learning,
            clientUpdatedAt: StudyRules.nextClientTimestamp(previous?.clientUpdatedAt, now: now),
            serverUpdatedAt: nil, resetAt: resetAt, schemaVersion: 2
        )
        changed[record.key] = record
        return changed
    }
}

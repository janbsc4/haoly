import Foundation
import Testing

@testable import HaolyCore

/// Answers the web app's `src/lib/stats.ts` and `src/lib/studyDays.ts` gave, exported by
/// `scripts/build_mac_data.mjs`.
private struct WebStats: Decodable {
    struct Case: Decodable {
        struct Range: Decodable {
            let range: Stats.Range
            let curve: [Stats.Point]
            let weeks: [Stats.Week]
            let gained: Int
            let estimatedBefore: String?
        }

        let progress: ProgressMap
        let studyDays: StudyDayMap
        let today: String
        let now: Int
        let openPackIds: [String]
        let firstRange: Stats.Range
        let ranges: [Range]
        let packs: [PackStats]
    }
    struct Recording: Decodable {
        struct Step: Decodable {
            let outcome: String?
            let after: ProgressMap
            let changed: StudyDayMap
        }

        let source, today: String
        let now, resetAt: Int
        let before: ProgressMap
        let steps: [Step]
    }
    struct Ticks: Decodable { let highest: Int, ticks: [Int] }

    let stats: [Case]
    let studyDays: [Recording]
    let axisTicks: [Ticks]
}

private func webStats() throws -> WebStats {
    try JSONDecoder().decode(WebStats.self, from: Data(contentsOf: generated.appending(path: "study-rules.json")))
}

@Suite("Swift stats give the web app's answers")
struct StatsTests {
    @Test func everyRangeShowsTheSameNumbers() throws {
        for expected in try webStats().stats {
            for web in expected.ranges {
                let stats = Stats(
                    progress: expected.progress, studyDays: expected.studyDays, today: expected.today,
                    now: expected.now, range: web.range
                )
                #expect(stats.curve == web.curve)
                #expect(stats.weeks == web.weeks)
                #expect(stats.gained == web.gained)
                #expect(stats.estimatedBefore == web.estimatedBefore)
            }
            #expect(Stats.firstRange(
                progress: expected.progress, studyDays: expected.studyDays, today: expected.today, now: expected.now
            ) == expected.firstRange)
        }
    }

    @Test func packsComeInTheSameOrder() throws {
        struct Saved: Encodable {
            let schemaVersion = 1
            let progress: ProgressMap
            let favorites: FavoriteMap = [:]
            let openPackIds: [String]
            let packsUpdatedAt = 0
            let resetAt = 0
        }
        let library = try loadLibrary()
        let units = StudyRules.createStudyUnits(library.cards)
        for expected in try webStats().stats {
            let saved = Saved(progress: expected.progress, openPackIds: expected.openPackIds)
            let state = try JSONDecoder().decode(LearnerState.self, from: JSONEncoder().encode(saved))
            #expect(state.packStats(units, packs: library.packs) == expected.packs)
        }
    }

    @Test func answersAreRecordedTheSame() throws {
        for expected in try webStats().studyDays {
            var days: StudyDayMap = [:]
            for step in expected.steps {
                let outcome: RecallOutcome? = switch step.outcome {
                case "missed": .missed
                case "recalled": .recalled
                default: nil
                }
                let changed = StudyDays.recordAnswer(
                    days, before: expected.before, after: step.after, outcome: outcome, source: expected.source,
                    today: expected.today, now: expected.now, resetAt: expected.resetAt
                )
                #expect(changed == step.changed)
                days.merge(changed) { $1 }
            }
        }
    }

    @Test func gridLinesAreRoundNumbers() throws {
        for expected in try webStats().axisTicks {
            #expect(Stats.axisTicks(expected.highest) == expected.ticks)
        }
    }

    @Test func aDayEndsAtTheLearnersMidnight() throws {
        let newYear = 1_798_761_600_000  // 2027-01-01T00:00:00Z
        #expect(StudyDays.localDay(newYear, in: try #require(TimeZone(identifier: "Europe/Madrid"))) == "2027-01-01")
        #expect(StudyDays.localDay(newYear, in: try #require(TimeZone(identifier: "America/Bogota"))) == "2026-12-31")
        #expect(StudyDays.isDay("2026-02-28") && !StudyDays.isDay("2026-02-30") && !StudyDays.isDay("28-02-2026"))
    }

    @Test func sentencesAreFilledIn() throws {
        let copy = try loadLibrary().strings
        #expect(copy.en.stats.know(1) == "You know 1 card" && copy.en.stats.know(1200) == "You know 1200 cards")
        #expect(copy.en.stats.gainedRest(.threeMonths) == "than 3 months ago")
        #expect(copy.es.stats.gainedAbout(22) == "unas 22 más")
        #expect(copy.es.stats.rememberedUp(from: 56, to: 84) == "Del 56 % al 84 %")
        #expect(copy.en.stats.progress(PackStats(packId: "CP001", mastered: 3, total: 12)) == "3 of 12")
    }
}

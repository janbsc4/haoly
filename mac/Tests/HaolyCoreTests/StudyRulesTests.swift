import Foundation
import Testing

@testable import HaolyCore

/// Answers the web app's `src/lib/study.ts` gave, exported by `scripts/build_mac_data.mjs`.
private struct WebRules: Decodable {
    struct Stats: Decodable { let lapses, streak: Int }
    struct Entry: Decodable {
        let entry: ProgressEntry
        let now: Int
        let weight: Double
        let due: Bool
        let stageIfKnown, stageIfLearning: Int
        let missed, recalled: Stats
        let nextTimestamp: Int
    }
    struct Sprinkle: Decodable { let regular, reviews, result: [Int] }
    struct Requeue: Decodable { let queue: [Int], index, unit: Int, result: [Int]? }
    struct Reshuffle: Decodable { let random: [Double], queue: [Int], index: Int, additions, result: [Int] }
    struct Session: Decodable {
        let random: [Double]
        let openPackIds: [String]
        let progress: ProgressMap
        let now: Int
        let queue, reviewKeys: [String]
    }

    let units: [String]
    let entries: [Entry]
    let sprinkles: [Sprinkle]
    let requeues: [Requeue]
    let reshuffles: [Reshuffle]
    let sessions: [Session]
}

private let generated = URL(filePath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appending(path: "Generated")

private func webRules() throws -> WebRules {
    try JSONDecoder().decode(WebRules.self, from: Data(contentsOf: generated.appending(path: "study-rules.json")))
}

func loadLibrary() throws -> Library {
    try Library(contentsOf: generated.appending(path: "library.json"))
}

private func replay(_ numbers: [Double]) -> StudyRules.Random {
    var remaining = numbers[...]
    return { remaining.removeFirst() }
}

@Suite("Swift study rules give the web app's answers")
struct StudyRulesTests {
    @Test func everyCardBecomesTheSameStudyUnits() throws {
        #expect(try StudyRules.createStudyUnits(loadLibrary().cards).map(\.key) == webRules().units)
    }

    @Test func eachEntryIsWeighedAndScheduledTheSame() throws {
        for expected in try webRules().entries {
            let entry = expected.entry
            #expect(StudyRules.difficultyWeight(entry) == expected.weight)
            #expect(StudyRules.isReviewDue(entry, now: expected.now) == expected.due)
            #expect(StudyRules.nextReviewStage(entry, status: .known, now: expected.now) == expected.stageIfKnown)
            #expect(StudyRules.nextReviewStage(entry, status: .learning, now: expected.now) == expected.stageIfLearning)
            let missed = StudyRules.nextRecallStats(entry, outcome: .missed)
            #expect(missed.lapses == expected.missed.lapses)
            #expect(missed.streak == expected.missed.streak)
            let recalled = StudyRules.nextRecallStats(entry, outcome: .recalled)
            #expect(recalled.lapses == expected.recalled.lapses)
            #expect(recalled.streak == expected.recalled.streak)
            #expect(StudyRules.nextClientTimestamp(entry.clientUpdatedAt, now: expected.now) == expected.nextTimestamp)
        }
    }

    @Test func reviewsAreSprinkledInTheSamePlaces() throws {
        for expected in try webRules().sprinkles {
            #expect(StudyRules.sprinkleReviews(expected.regular, expected.reviews) == expected.result)
        }
    }

    @Test func missedCardsComeBackAtTheSamePlace() throws {
        for expected in try webRules().requeues {
            let result = StudyRules.requeueMissedUnit(expected.queue, currentIndex: expected.index, unit: expected.unit)
            #expect(result == expected.result)
        }
    }

    @Test func openingAPackReshufflesTheSameWay() throws {
        for expected in try webRules().reshuffles {
            let result = StudyRules.reshuffleStudyQueueAfterPackOpening(
                expected.queue, currentIndex: expected.index, additions: expected.additions,
                random: replay(expected.random)
            )
            #expect(result == expected.result)
        }
    }

    @Test func wholeSessionsComeOutInTheSameOrder() throws {
        let units = try StudyRules.createStudyUnits(loadLibrary().cards)
        for expected in try webRules().sessions {
            let (queue, reviewKeys) = StudyRules.studySessionQueue(
                regular: StudyRules.studyUnits(
                    units, progress: expected.progress, openPackIds: Set(expected.openPackIds)
                ),
                units: units, progress: expected.progress, now: expected.now, random: replay(expected.random)
            )
            #expect(queue.map(\.key) == expected.queue)
            #expect(reviewKeys.sorted() == expected.reviewKeys)
        }
    }
}

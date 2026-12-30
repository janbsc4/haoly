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
        let today: String
        let recallDays: [String]
        let earnsMastery: Bool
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
        let filters: Filters
        let favorites: FavoriteMap
        let mastered, favorite: [String]
        let suggestsPack: Bool
    }
    struct Walk: Decodable {
        struct Tally: Decodable { let primary, secondary, skipped, reviewed: Int }
        struct Card: Decodable, Equatable {
            let key: String
            let isReview, isMastered, offersMissed, offersSkip: Bool
            let primary: String
        }
        struct Step: Decodable {
            let action: String
            let index: Int
            let revealed, completed: Bool
            let tally: Tally
            let card: Card?
        }
        struct Answer: Decodable { let key: String, status: ProgressStatus, lapses, streak: Int, recallDays: [String] }

        let random: [Double]
        let view: StudyView
        let state: LearnerState
        let now: Int
        let steps: [Step]
        let queue: [String]
        let answers: [Answer]
    }
    struct Filters: Decodable {
        let query, topic, type: String

        var filter: CardFilter {
            CardFilter(query: query, topic: topic == "all" ? nil : topic, kind: CardKind(rawValue: type))
        }
    }
    struct Drill: Decodable {
        struct Round: Decodable {
            let cardId: String
            let kind: DrillKind
            let spoken: [Tone]?
            let options: [String]?
            let answer: Int?
        }

        let random: [Double]
        let kind: DrillKind
        let locale: AppLocale
        let openPackIds, seenCardIds: [String]
        let rounds: [Round]
    }
    struct Reading: Decodable { let hanzi, pinyin: String, readings: [String]? }
    struct Threshold: Decodable { let known: [String], suggestsPack: Bool }
    struct Search: Decodable { let locale: AppLocale, query: String, cards: [String] }

    let units: [String]
    let readings: [Reading]
    let entries: [Entry]
    let sprinkles: [Sprinkle]
    let requeues: [Requeue]
    let reshuffles: [Reshuffle]
    let sessions: [Session]
    let walks: [Walk]
    let drills: [Drill]
    let thresholds: [Threshold]
    let searches: [Search]
}

let generated = URL(filePath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appending(path: "Generated")

private func webRules() throws -> WebRules {
    try JSONDecoder().decode(WebRules.self, from: Data(contentsOf: generated.appending(path: "study-rules.json")))
}

func loadLibrary() throws -> Library {
    try Library(contentsOf: generated.appending(path: "Resources/library.json"))
}

func loadDrills(_ library: Library) throws -> DrillMaker {
    try DrillMaker(contentsOf: generated.appending(path: "Resources/listening.json"), cards: library.cards)
}

func loadSearch(_ library: Library) throws -> CardSearch {
    try CardSearch(contentsOf: generated.appending(path: "Resources/search.json"), cards: library.cards)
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

    @Test func pinyinLinesUpWithTheChineseItReads() throws {
        let pinyin = try loadLibrary().pinyinReadings
        for expected in try webRules().readings {
            #expect(pinyin.readings(expected.hanzi, expected.pinyin) == expected.readings, "\(expected.hanzi)")
        }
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
            #expect(StudyRules.nextRecallDays(entry, outcome: .recalled, today: expected.today) == expected.recallDays)
            #expect(StudyRules.nextRecallDays(entry, outcome: .missed, today: expected.today) == [])
            #expect(StudyRules.earnsMastery(entry, today: expected.today) == expected.earnsMastery)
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
        let library = try loadLibrary()
        let units = StudyRules.createStudyUnits(library.cards)
        let search = try loadSearch(library)
        for expected in try webRules().sessions {
            let matching = search.matches(expected.filters.filter, locale: .en)
            func visible(_ view: StudyView) -> [StudyUnit] {
                StudyRules.visibleUnits(
                    units, view: view, progress: expected.progress, favorites: expected.favorites,
                    openPackIds: Set(expected.openPackIds), matching: matching
                )
            }
            let (queue, reviewKeys) = StudyRules.studySessionQueue(
                regular: visible(.study), units: units, progress: expected.progress, matching: matching,
                now: expected.now, random: replay(expected.random)
            )
            #expect(queue.map(\.key) == expected.queue)
            #expect(reviewKeys.sorted() == expected.reviewKeys)
            #expect(visible(.mastered).map(\.key) == expected.mastered)
            #expect(visible(.favorites).map(\.key) == expected.favorite)
            #expect(StudyRules.packOpeningThresholdReached(
                units, openPackIds: Set(expected.openPackIds), progress: expected.progress
            ) == expected.suggestsPack)
        }
    }

    @Test func everyStepOfASessionLeadsToTheSameCard() throws {
        let units = try StudyRules.createStudyUnits(loadLibrary().cards)
        for walk in try webRules().walks {
            var state = walk.state
            let random = replay(walk.random)
            var session = StudySession(view: walk.view, units: units, state: state, now: walk.now, random: random)
            for (number, step) in walk.steps.enumerated() {
                let words = step.action.split(separator: " ").map(String.init)
                switch words[0] {
                case "reveal": session.reveal()
                case "choose":
                    let choice: StudySession.Choice = switch words[1] {
                    case "missed": .missed
                    case "primary": .primary
                    default: .secondary
                    }
                    session.choose(choice, state: &state, now: walk.now)
                case "skip": session.skip(state)
                case "star":
                    guard let card = session.current?.card else { break }
                    state.toggleFavorite(card, now: walk.now)
                    session.leaveCardOutsideView(state)
                default:
                    state.openPack(words[1], now: walk.now)
                    session.add(units.filter {
                        $0.card.packId == words[1] && state.progress[$0.key]?.status != .known
                    }, random: random)
                }
                let card = session.current.map {
                    WebRules.Walk.Card(
                        key: $0.key, isReview: session.isReview, isMastered: session.isMastered(in: state),
                        offersMissed: session.offersMissed, offersSkip: session.offersSkip, primary: "\(session.primary)"
                    )
                }
                let place: Comment = "\(walk.view), step \(number): \(step.action)"
                #expect(card == step.card, place)
                #expect(session.isRevealed == step.revealed && session.isCompleted == step.completed, place)
                #expect(session.index == step.index, place)
                #expect(session.tally == SessionTally(
                    primary: step.tally.primary, secondary: step.tally.secondary, skipped: step.tally.skipped,
                    reviewed: step.tally.reviewed
                ), place)
            }
            #expect(session.queue.map(\.key) == walk.queue)
            #expect(state.progress.count == walk.answers.count)
            for answer in walk.answers {
                let entry = state.progress[answer.key]
                #expect(entry?.status == answer.status, "\(answer.key)")
                #expect(entry?.recallDays ?? [] == answer.recallDays, "\(answer.key)")
                #expect(entry?.lapses ?? 0 == answer.lapses && entry?.streak ?? 0 == answer.streak, "\(answer.key)")
            }
        }
    }

    @Test func listeningDrillsAskTheSameQuestions() throws {
        let library = try loadLibrary()
        let maker = try loadDrills(library)
        for expected in try webRules().drills {
            let rounds = maker.drill(
                expected.kind, openPackIds: Set(expected.openPackIds), seenCardIds: Set(expected.seenCardIds),
                locale: expected.locale, random: replay(expected.random)
            )
            #expect(rounds.map(\.item.card.id) == expected.rounds.map(\.cardId))
            for (round, web) in zip(rounds, expected.rounds) {
                switch round.question {
                case .tones(let syllables):
                    #expect(web.kind == .tones && syllables.map(\.spoken) == web.spoken)
                case .choice(let options, let answer):
                    #expect(options == web.options && answer == web.answer)
                }
            }
        }
    }

    @Test func anExampleThatRepeatsThePhraseIsLeftOut() throws {
        let cards = try Dictionary(uniqueKeysWithValues: loadLibrary().cards.map { ($0.id, $0) })
        // "My birthday is June 20.", twice.
        #expect(try !#require(cards["FC228"]).hasExample)
        // Dumplings, and "I like eating dumplings."
        #expect(try #require(cards["FC201"]).hasExample)
        // How months are named: the example is the only Chinese to see.
        #expect(try #require(cards["FC211"]).hasExample)
    }

    @Test func anotherPackIsSuggestedAtTheSamePoint() throws {
        let library = try loadLibrary()
        let units = StudyRules.createStudyUnits(library.cards)
        for expected in try webRules().thresholds {
            var state = LearnerState(firstPackId: library.packs[0].id)
            for unit in units where expected.known.contains(unit.key) {
                state.record(unit, status: .known, outcome: nil, now: 1)
            }
            #expect(state.suggestedPack(library.packs, units: units)?.id == (expected.suggestsPack ? "CP002" : nil))
        }
    }

    @Test func searchingFindsTheSameCards() throws {
        let library = try loadLibrary()
        let search = try loadSearch(library)
        for expected in try webRules().searches {
            let found = search.matches(CardFilter(query: expected.query), locale: expected.locale)
            #expect(found ?? Set(library.cards.map(\.id)) == Set(expected.cards), "\(expected.query)")
        }
    }
}

import Foundation
import Testing

@testable import HaolyCore

private let now = 1_800_000_000_000
private let day = 24 * 60 * 60 * 1000

/// A learner with only the first pack open.
private struct Learner {
    let units: [StudyUnit]
    var state: LearnerState
    var session: StudySession

    init(_ view: StudyView = .study, at time: Int = now, prepare: (inout LearnerState, [StudyUnit]) -> Void = { _, _ in }) throws {
        let library = try loadLibrary()
        units = StudyRules.createStudyUnits(library.cards)
        state = LearnerState(firstPackId: library.packs[0].id)
        prepare(&state, units)
        session = StudySession(view: view, units: units, state: state, now: time, random: { 0.5 })
    }

    mutating func answer(_ choice: StudySession.Choice) {
        session.reveal()
        session.choose(choice, state: &state, now: now)
    }
}

@Suite struct StudySessionTests {
    @Test func aNewLearnerStudiesTheFirstPack() throws {
        let learner = try Learner()
        #expect(learner.session.queue.count == 51)
        #expect(learner.session.queue.allSatisfy { $0.card.packId == "CP001" })
        #expect(!learner.session.isRevealed)
    }

    @Test func nothingIsSavedBeforeTheAnswerIsShown() throws {
        var learner = try Learner()
        #expect(!learner.session.choose(.primary, state: &learner.state, now: now))
        #expect(learner.state.progress.isEmpty)
        #expect(learner.session.index == 0)
    }

    @Test func aMissedCardComesBackAfterThreeOthersAtMostTwice() throws {
        var learner = try Learner()
        let key = try #require(learner.session.current?.key)
        for appearance in 1...3 {
            #expect(learner.session.current?.key == key)
            learner.answer(.missed)
            #expect(learner.state.progress[key]?.lapses == appearance)
            guard appearance < 3 else { break }
            for _ in 0..<3 { learner.answer(.primary) }
        }
        #expect(!learner.session.queue[learner.session.index...].contains { $0.key == key })
    }

    @Test func aRecalledCardStaysInStudyAndAMasteredOneLeaves() throws {
        var learner = try Learner()
        let recalled = try #require(learner.session.current?.key)
        learner.answer(.primary)
        #expect(learner.state.progress[recalled]?.status == .learning)
        #expect(learner.state.progress[recalled]?.streak == 1)

        let mastered = try #require(learner.session.current?.key)
        learner.answer(.secondary)
        #expect(learner.state.progress[mastered]?.status == .known)
        #expect(learner.session.tally == SessionTally(primary: 1, secondary: 1))
    }

    @Test func aCardRecalledOnThreeDaysMovesToMasteredByItself() throws {
        var learner = try Learner { state, units in
            for ago in [3, 2, 2] { state.record(units[0], status: .learning, outcome: .recalled, now: now - ago * day) }
        }
        let key = learner.units[0].key
        while learner.session.current?.key != key { learner.session.skip(learner.state) }
        #expect(learner.state.progress[key]?.recallDays?.count == 2)
        #expect(learner.session.isAboutToMaster(learner.state, now: now))
        learner.answer(.primary)
        #expect(learner.state.progress[key]?.status == .known)
        #expect(learner.state.progress[key]?.recallDays == nil)
        #expect(learner.session.tally.secondary == 1)
    }

    @Test func aCardKnownAlreadyNeedsNoAnswer() throws {
        var learner = try Learner()
        let key = try #require(learner.session.current?.key)
        learner.session.choose(.secondary, state: &learner.state, now: now)
        #expect(learner.state.progress[key]?.status == .known)
        #expect(learner.state.progress[key]?.streak == nil)
    }

    @Test func aDueReviewKeepsItsMasteryOrReturnsToStudy() throws {
        let outcomes: [(StudySession.Choice, ProgressStatus, Int?)] = [(.primary, .known, 1), (.secondary, .learning, nil)]
        for (choice, status, stage) in outcomes {
            var reviewed = ""
            var learner = try Learner { state, units in
                reviewed = units[0].key
                state.record(units[0], status: .known, outcome: .recalled, now: now - 4 * day)
            }
            while !learner.session.isReview { learner.session.skip(learner.state) }
            #expect(learner.session.current?.key == reviewed)
            learner.answer(choice)
            #expect(learner.state.progress[reviewed]?.status == status)
            #expect(learner.state.progress[reviewed]?.reviewStage == stage)
        }
    }

    @Test func anAnswerCanBeTakenBackAndGivenAgain() throws {
        var learner = try Learner()
        learner.answer(.missed)
        let unit = try #require(learner.session.current)
        let (session, state) = (learner.session, learner.state)
        let saved = learner.state.savedAnswer(unit.key)

        learner.answer(.secondary)
        let answered = learner.state.savedAnswer(unit.key)
        #expect(learner.state.progress[unit.key]?.status == .known)

        learner.state.restore(saved)
        learner.session = session
        #expect(learner.state.progress == state.progress)
        #expect(learner.session.current?.key == unit.key)
        let today = try #require(learner.state.studyDays.values.first { $0.source == learner.state.source })
        #expect(today.answered == 1 && today.missed == 1 && today.mastered == 0 && today.learning == 1)

        learner.state.restore(answered)
        #expect(learner.state.progress[unit.key]?.status == .known)
        #expect(learner.state.studyDays[today.key]?.answered == 2)
        #expect(learner.state.studyDays[today.key]?.mastered == 1)
        #expect(!learner.state.isSynced)
    }

    @Test func takingBackAReviewKeepsItDue() throws {
        let reviewed = now - 60 * day
        var learner = try Learner { state, units in
            state.record(units[0], status: .known, outcome: nil, now: reviewed)
        }
        let key = learner.units[0].key
        let saved = learner.state.savedAnswer(key)
        learner.state.record(learner.units[0], status: .learning, outcome: .missed, now: now)
        learner.state.restore(saved)
        #expect(learner.state.progress[key]?.clientUpdatedAt == reviewed)
        #expect(learner.state.progress[key]?.status == .known)
    }

    @Test func skippingEveryCardEndsTheSessionWithoutProgress() throws {
        var learner = try Learner()
        for _ in 0..<51 { learner.session.skip(learner.state) }
        #expect(learner.session.isCompleted)
        #expect(learner.session.tally.skipped == 51)
        #expect(learner.state.progress.isEmpty)
    }

    @Test func masteredCardsStayOrGoBackToStudy() throws {
        var learner = try Learner(.mastered) { state, units in
            for unit in units.prefix(3) { state.record(unit, status: .known, outcome: nil, now: now - day) }
        }
        #expect(learner.session.queue.count == 3)
        #expect(!learner.session.offersSkip && !learner.session.offersMissed)
        let kept = try #require(learner.session.current?.key)
        learner.answer(.primary)
        #expect(learner.state.progress[kept]?.status == .known)
        let moved = try #require(learner.session.current?.key)
        learner.answer(.secondary)
        #expect(learner.state.progress[moved]?.status == .learning)
        #expect(learner.state.progress[moved]?.lapses == 1)
        // A miss comes back only in Study.
        #expect(learner.session.queue.count == 3)
        #expect(learner.session.tally == SessionTally(primary: 1, secondary: 1))
    }

    @Test func favoritesKeepTheirStatusAndAreNotRated() throws {
        var learner = try Learner(.favorites) { state, units in
            state.toggleFavorite(units[0].card, now: now)
            state.record(units[0], status: .known, outcome: nil, now: now - day)
        }
        #expect(learner.session.queue.count == 2)
        for _ in 0..<2 {
            let unit = try #require(learner.session.current)
            let known = learner.state.isKnown(unit)
            #expect(learner.session.isMastered(in: learner.state) == known)
            learner.answer(.primary)
            #expect(learner.state.isKnown(unit) == known)
            #expect(learner.state.progress[unit.key]?.streak == nil)
        }
        #expect(learner.session.isCompleted)
    }

    @Test func aCardMovesToMasteredWithoutShowingItsAnswer() throws {
        var learner = try Learner()
        let unit = try #require(learner.session.current)
        #expect(learner.session.canMoveCard(to: .mastered, learner.state))
        #expect(learner.session.canMoveCard(to: .favorites, learner.state))
        #expect(!learner.session.canMoveCard(to: .study, learner.state))

        learner.session.moveCard(state: &learner.state, now: now)
        #expect(learner.state.isKnown(unit))
        // Nobody said that they knew it.
        #expect(learner.state.progress[unit.key]?.streak == nil)
        #expect(learner.session.tally.secondary == 1)
        #expect(learner.session.current?.key != unit.key)
    }

    @Test func aMasteredCardMovesBackToStudy() throws {
        var learner = try Learner(.mastered) { state, units in
            state.record(units[0], status: .known, outcome: .recalled, now: now - day)
            state.toggleFavorite(units[0].card, now: now)
        }
        let unit = try #require(learner.session.current)
        #expect(learner.session.canMoveCard(to: .study, learner.state))
        #expect(!learner.session.canMoveCard(to: .mastered, learner.state))
        #expect(!learner.session.canMoveCard(to: .favorites, learner.state))

        learner.session.moveCard(state: &learner.state, now: now)
        #expect(!learner.state.isKnown(unit))
        #expect(learner.state.progress[unit.key]?.lapses == nil)
        #expect(learner.session.current == nil)
        for view in StudyView.allCases { #expect(!learner.session.canMoveCard(to: view, learner.state)) }
    }

    @Test func takingTheLastStarAwayEmptiesFavorites() throws {
        var learner = try Learner(.favorites) { state, units in state.toggleFavorite(units[0].card, now: now) }
        learner.state.toggleFavorite(learner.units[0].card, now: now)
        let left = learner.session.leaveCardOutsideView(learner.state)
        #expect(left)
        #expect(learner.session.queue.isEmpty && !learner.session.isCompleted)
    }

    @Test func resettingLeavesOnlyTheFirstPack() throws {
        var learner = try Learner()
        learner.answer(.primary)
        learner.state.openPack("CP002", now: now)
        learner.state.reset(firstPackId: "CP001", now: now)
        #expect(learner.state.progress.isEmpty)
        #expect(learner.state.openPackIds == ["CP001"])
        #expect(learner.state.resetAt == now)
    }

    @Test func aPackOpenedAfterTheLastCardContinuesTheSession() throws {
        var learner = try Learner()
        for _ in 0..<51 { learner.session.skip(learner.state) }
        learner.session.add(learner.units.filter { $0.card.packId == "CP002" }, random: { 0.5 })
        #expect(learner.session.current?.card.packId == "CP002")
    }
}

@Suite struct LearnerStoreTests {
    private let directory = FileManager.default.temporaryDirectory.appending(path: "haoly-\(UUID().uuidString)")

    @Test func savedStateIsReadBackUnchanged() throws {
        let store = LearnerStore(directory: directory, onFailure: { Issue.record("Saving failed") })
        #expect(store.load() == nil)
        var learner = try Learner()
        learner.answer(.missed)
        learner.state.openPack("CP003", now: now)
        store.save(learner.state)
        store.flush()
        #expect(store.load() == learner.state)
    }

    /// Losing one would lose what a learner studied before they updated the app.
    @Test func aFileFromBeforeThereWereDaysIsStillRead() throws {
        var learner = try Learner()
        learner.answer(.primary)
        learner.state.cursor = 9
        let whole = try JSONSerialization.jsonObject(with: JSONEncoder().encode(learner.state))
        var old = try #require(whole as? [String: Any])
        old["studyDays"] = nil
        old["source"] = nil
        var unsynced = try #require(old["unsynced"] as? [String: Any])
        unsynced["days"] = nil
        old["unsynced"] = unsynced
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: old).write(to: directory.appending(path: "guest-state.json"))

        let state = try #require(LearnerStore(directory: directory, onFailure: {}).load())
        #expect(state.progress == learner.state.progress && state.unsynced.progress.count == 1)
        #expect(state.studyDays.isEmpty)
        // Reads the account once more in full, for the days other devices recorded.
        #expect(state.cursor == 0)
    }

    @Test func anUnreadableFileIsKeptAside() throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try Data("{".utf8).write(to: directory.appending(path: "guest-state.json"))
        #expect(LearnerStore(directory: directory, onFailure: {}).load() == nil)
        let kept = try FileManager.default.contentsOfDirectory(atPath: directory.path)
        #expect(kept.count == 1 && kept[0].hasPrefix("guest-state.unreadable-"))
    }
}

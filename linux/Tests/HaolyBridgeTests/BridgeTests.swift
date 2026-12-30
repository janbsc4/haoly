import Foundation
import Testing

@testable import HaolyBridge
@testable import HaolyCore

private let resources = URL(filePath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appending(path: "Generated/Resources")

/// The commands the Qt app sends, against the cards it ships with.
@MainActor struct BridgeTests {
    private let directory = FileManager.default.temporaryDirectory.appending(path: "haoly-\(UUID().uuidString)")

    private func bridge() throws -> Bridge {
        try Bridge(resources: resources, directory: directory, locale: .en, host: Host(
            changed: {}, reply: { _, _ in }, sha256: { _ in "" }, readSecret: { nil }, writeSecret: { _ in true }
        ))
    }

    private func state(_ bridge: Bridge, _ command: String, _ arguments: Bridge.Arguments = .init()) throws -> StateShown {
        try #require(try bridge.call(command, arguments) as? StateShown)
    }

    @Test func answersAreSavedForTheNextLaunch() throws {
        let first = try bridge()
        _ = try state(first, "reveal")
        let after = try state(first, "choose", .init(choice: "secondary"))
        #expect(after.mastered == 1)
        _ = try state(first, "quit")
        #expect(try state(bridge(), "state").mastered == 1)
    }

    @Test func undoAndRedoGoBackAndForthOverAnAnswer() throws {
        let bridge = try bridge()
        let before = try state(bridge, "reveal")
        let after = try state(bridge, "choose", .init(choice: "secondary"))
        let undone = try state(bridge, "undo")
        #expect(undone.session.card == before.session.card && undone.session.isRevealed)
        #expect(undone.mastered == 0 && !undone.canUndo && undone.canRedo)
        let redone = try state(bridge, "redo")
        #expect(redone.session.card == after.session.card && redone.mastered == 1 && redone.canUndo)
    }

    @Test func theThirdDayOfRecallsIsAnnouncedBeforeTheCardLeaves() throws {
        let bridge = try bridge()
        #expect(try !state(bridge, "reveal").session.isAboutToMaster)
        bridge.learner.change { state in
            for ago in [3, 2] {
                let now = LearnerModel.now - ago * 24 * 60 * 60 * 1000
                for unit in bridge.learner.units { state.record(unit, status: .learning, outcome: .recalled, now: now) }
            }
        }
        #expect(try state(bridge, "state").session.isAboutToMaster)
        let after = try state(bridge, "choose", .init(choice: "primary"))
        #expect(after.mastered == 1 && !after.session.isAboutToMaster)
    }

    @Test func nothingIsAnsweredBeforeTheAnswerIsShown() throws {
        let bridge = try bridge()
        let before = try state(bridge, "state")
        let after = try state(bridge, "choose", .init(choice: "primary"))
        #expect(after.session.presentation == before.session.presentation && !after.canUndo)
    }

    @Test func openingAPackAddsItsCardsToTheSession() throws {
        let bridge = try bridge()
        let before = try state(bridge, "state")
        let after = try state(bridge, "openPack", .init(id: "CP002"))
        #expect(after.openPacks == ["CP001", "CP002"])
        #expect(after.session.total > before.session.total && after.session.card == before.session.card)
    }

    @Test func aFilterNarrowsTheCounts() throws {
        let bridge = try bridge()
        let all = try state(bridge, "state").counts["study"]!
        let some = try state(bridge, "filter", .init(query: "wǒ")).counts["study"]!
        #expect(some > 0 && some < all)
    }

    @Test func takingAwayTheOnlyStarEmptiesFavorites() throws {
        let bridge = try bridge()
        let starred = try state(bridge, "favorite").session
        // A word is asked in both directions, a concept in one.
        #expect(
            try state(bridge, "view", .init(view: "favorites")).session.total == (starred.direction == "concept" ? 1 : 2)
        )
        let empty = try state(bridge, "favorite")
        #expect(empty.session.card == nil && empty.session.total == 0)
    }

    @Test func aToneDrillEndsAfterEveryRoundIsAnswered() throws {
        let bridge = try bridge()
        var drill = try #require(try bridge.call("drill.start", .init(kind: "tones")) as? DrillShown)
        #expect(drill.total == 10)
        while let syllables = drill.syllables {
            for _ in syllables { drill = try #require(try bridge.call("drill.answer", .init(number: 1)) as? DrillShown) }
            #expect(drill.isAnswered)
            drill = try #require(try bridge.call("drill.next", .init()) as? DrillShown)
        }
        #expect(drill.score + drill.missed.count == drill.total)
    }

    @Test func aReplyBringsWhatToReadAloud() throws {
        let line = #"{"chinese":"你好！","pinyin":"nǐ hǎo!","meaning":"","feedback":"","hint":"","practicedCardIds":[]}"#
        let reply = try JSONDecoder().decode(ChatReply.self, from: Data(line.utf8))
        #expect(Bridge.Reply(.answered(reply)).pinyin == "nǐ hǎo!")
        #expect(Bridge.Reply(.abandoned).done && Bridge.Reply(.abandoned).pinyin == nil)
        #expect(!Bridge.Reply(.unanswered).done)
    }

    @Test func unknownCommandsAreRefused() throws {
        let bridge = try bridge()
        #expect(throws: Bridge.Failure.self) { try bridge.call("nonsense", .init()) }
    }
}

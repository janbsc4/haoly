import Foundation
import Testing

@testable import HaolyCore

@MainActor private func makeLearner(in directory: URL?, uid: String? = nil) throws -> LearnerModel {
    let library = try loadLibrary()
    let search = try CardSearch(contentsOf: generated.appending(path: "Resources/search.json"), cards: library.cards)
    return LearnerModel(library: library, search: { search }, directory: directory, uid: uid, locale: .en)
}

private func newDirectory() -> URL {
    FileManager.default.temporaryDirectory.appending(path: "haoly-\(UUID().uuidString)")
}

@MainActor struct SessionModelTests {
    @Test func goingBackAndForthOverAnAnswerRestoresBothSides() throws {
        let learner = try makeLearner(in: nil)
        let model = SessionModel(learner: learner)
        model.reveal()
        let card = model.session.current?.key
        let before = try #require(model.choose(.secondary))
        #expect(learner.state.totals.mastered == 1 && model.session.current?.key != card)

        let after = model.goBack(to: before)
        #expect(learner.state.totals.mastered == 0 && model.session.current?.key == card && model.session.isRevealed)
        _ = model.goBack(to: after)
        #expect(learner.state.totals.mastered == 1 && model.session.current?.key != card)
    }

    @Test func whatDoesNothingLeavesNothingToTakeBack() throws {
        let model = SessionModel(learner: try makeLearner(in: nil), view: .mastered)
        #expect(model.choose(.primary) == nil && model.skip() == nil && model.toggleFavorite() == nil)
        #expect(model.presentation == 0)
    }

    @Test func aPackOpenedAnywhereJoinsEverySessionAndEndsItsUndo() throws {
        let learner = try makeLearner(in: nil)
        let (here, there) = (SessionModel(learner: learner), SessionModel(learner: learner))
        var forgotten = 0
        there.onForgetUndo = { forgotten += 1 }
        let (card, count) = (there.session.current?.key, there.session.queue.count)
        learner.open(learner.library.packs[1])
        #expect(there.session.current?.key == card && there.session.queue.count > count && forgotten == 1)
        #expect(here.session.queue.count == there.session.queue.count)
    }

    @Test func aFilterHoldsForPacksOpenedLater() throws {
        let learner = try makeLearner(in: nil)
        let model = SessionModel(learner: learner)
        let all = model.count(.study)
        model.apply(CardFilter(query: "wǒ"))
        #expect(model.count(.study) > 0 && model.count(.study) < all)
        let matching = learner.matches(model.filter)
        for pack in learner.library.packs { learner.open(pack) }
        #expect(model.session.queue.allSatisfy { matching?.contains($0.card.id) == true })
    }

    @Test func startingOverStartsANewSession() throws {
        let learner = try makeLearner(in: nil)
        let model = SessionModel(learner: learner)
        model.reveal()
        _ = model.choose(.primary)
        learner.startOver()
        #expect(model.session.index == 0 && !model.session.isRevealed && learner.state.progress.isEmpty)
    }
}

@MainActor struct LearnerModelTests {
    @Test func aFailedSaveIsNoticed() async throws {
        let file = newDirectory()
        try Data().write(to: file)
        // No folder can be made inside a file.
        let learner = try makeLearner(in: file.appending(path: "folder"))
        learner.open(learner.library.packs[1])
        learner.finishSaving()
        for _ in 0..<200 where !learner.savingFailed { try await Task.sleep(for: .milliseconds(5)) }
        #expect(learner.savingFailed)
    }

    @Test func anAccountWithoutItsFileStartsAsAGuest() throws {
        #expect(try makeLearner(in: newDirectory(), uid: "alice").uid == nil)
    }
}

@MainActor struct AccountModelTests {
    private let firebase = FakeFirebase()
    private let directory = newDirectory()

    private func makeModel(_ learner: LearnerModel) -> AccountModel {
        AccountModel(
            learner: learner, backend: FakeFirebase.backend, transport: firebase.transport,
            place: .init(directory: directory, secrets: MemorySecret())
        )
    }

    private func study(_ learner: LearnerModel) {
        learner.change { $0.record(learner.units[0], status: .known, outcome: .recalled, now: LearnerModel.now) }
    }

    @Test func signingInTakesTheGuestsStudyAlongAndLastsUntilTheNextLaunch() async throws {
        let learner = try makeLearner(in: directory)
        study(learner)
        let model = makeModel(learner)
        try await model.signIn(email: "alice@example.com", password: "secret1", guest: .join)
        await model.engine?.sync()
        #expect(learner.uid == "alice" && learner.state.totals.mastered == 1 && learner.state.isSynced)
        #expect(await firebase.received["commit"]?.contains { $0.contains(learner.units[0].card.id) } == true)

        learner.finishSaving()
        let next = try makeLearner(in: directory, uid: AccountModel.savedAccount(directory)?.uid)
        #expect(next.uid == "alice" && next.state == learner.state)
        #expect(makeModel(next).account?.email == "alice@example.com")
        // The guest left nothing behind.
        #expect(try makeLearner(in: directory).state.progress.isEmpty)
    }

    @Test func aFailedSignInLeavesTheGuestAsTheyWere() async throws {
        let learner = try makeLearner(in: directory)
        study(learner)
        let (model, before) = (makeModel(learner), learner.state)
        await firebase.setStudyData(false)
        await #expect(throws: AccountError.offline) { try await model.signIn(email: "alice@example.com", password: "secret1", guest: .join) }
        #expect(learner.uid == nil && learner.state == before && model.account == nil && !model.mustSignInAgain)
    }

    @Test func theGuestsStudyIsOnlyDiscardedWhenTheAccountHasItsOwn() async throws {
        let learner = try makeLearner(in: directory)
        let model = makeModel(learner)
        #expect(!model.hasGuestStudy)
        study(learner)
        learner.open(learner.library.packs[1])
        #expect(model.hasGuestStudy)
        let own = learner.units[0].card.id, accounts = learner.library.cards[5].id
        #expect(own != accounts)

        // Nobody loses what they studied to an empty account.
        try await model.signIn(email: "alice@example.com", password: "secret1", guest: .discard)
        #expect(learner.state.progress.values.map(\.cardId) == [own] && !model.hasGuestStudy)

        #expect(await model.signOut(discarding: true))
        study(learner)
        learner.open(learner.library.packs[1])
        await firebase.setStudied(accounts)
        try await model.signIn(email: "bob@example.com", password: "secret1", guest: .discard)
        #expect(learner.state.progress.values.map(\.cardId) == [accounts])
        #expect(learner.state.studyDays.isEmpty && !learner.state.openPackIds.contains(learner.library.packs[1].id))
    }

    @Test func theGuestsStudyJoinsTheAccounts() async throws {
        let learner = try makeLearner(in: directory)
        study(learner)
        let accounts = learner.library.cards[5].id
        await firebase.setStudied(accounts)
        try await makeModel(learner).signIn(googleIdToken: "alice", guest: .join)
        #expect(Set(learner.state.progress.values.map(\.cardId)) == [learner.units[0].card.id, accounts])
    }

    @Test func oneAccountsStudyNeverReachesAnother() async throws {
        let learner = try makeLearner(in: directory)
        let model = makeModel(learner)
        try await model.signIn(email: "alice@example.com", password: "secret1", guest: .join)
        study(learner)
        try await model.signIn(email: "bob@example.com", password: "secret1", guest: .join)
        #expect(learner.uid == "bob" && learner.state.progress.isEmpty)
    }

    @Test func signingOutWaitsForAnswersThatWereNotSent() async throws {
        let learner = try makeLearner(in: directory)
        let model = makeModel(learner)
        try await model.signIn(email: "alice@example.com", password: "secret1", guest: .join)
        await model.engine?.sync()
        let conversation = ChatSession.file(of: "alice", locale: .en, in: directory)
        try Data().write(to: conversation)
        await firebase.setStudyData(false)
        study(learner)
        #expect(await !model.signOut())
        #expect(learner.uid == "alice" && learner.state.totals.mastered == 1)

        #expect(await model.signOut(discarding: true))
        #expect(learner.uid == nil && learner.state.progress.isEmpty && model.account == nil)
        #expect(AccountModel.savedAccount(directory) == nil)
        #expect(!FileManager.default.fileExists(atPath: conversation.path))
    }

    @Test func nobodyElseCanConfirmWhoIsDeletingTheAccount() async throws {
        let model = makeModel(try makeLearner(in: directory))
        try await model.signIn(email: "alice@example.com", password: "secret1", guest: .join)
        try await model.confirmIdentity(password: "secret1")
        #expect(!model.mustSignInAgain)
        await #expect(throws: AccountError.wrongCredentials) { try await model.confirmIdentity(googleIdToken: "bob") }
        #expect(model.mustSignInAgain && model.account?.uid == "alice")
    }

    @Test func googlesCodeIsTradedForProof() async throws {
        let model = makeModel(try makeLearner(in: directory))
        #expect(try await model.googleIdToken(code: "4/a+b", verifier: "v", redirect: "app:/back") == "alice")
        let form = try #require(await firebase.received["token"]?.first)
        #expect(form.contains("code=4/a%2Bb") && form.contains("code_verifier=v") && form.contains("client_id=client.apps"))
    }
}

/// Léi's server, which can be kept waiting.
private actor FakeLei {
    static let url = URL(string: "https://lei.example/conversation")!
    private var isHeld = false
    private var waiting: CheckedContinuation<Void, Never>?
    private var answer = Answer(status: 200, body: Data(
        #"{"reply":{"chinese":"你好！","pinyin":"nǐ hǎo!","meaning":"","feedback":"","hint":"","practicedCardIds":[]},"remaining":2}"#.utf8
    ))

    nonisolated var transport: Transport { Transport { _ in await self.reply() } }

    func fail() { answer = Answer(status: 503, body: Data()) }
    func hold() { isHeld = true }
    func release() {
        isHeld = false
        waiting?.resume()
        waiting = nil
    }

    private func reply() async -> Answer {
        if isHeld { await withCheckedContinuation { waiting = $0 } }
        return answer
    }
}

@MainActor struct ChatModelTests {
    private let lei = FakeLei()
    private let directory = newDirectory()

    private func makeChat(_ learner: LearnerModel, saveGuest: @escaping (ChatGuest) -> Void = { _ in }) throws -> ChatModel {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let backend = Backend(apiKey: "key", projectId: "project", chatURL: FakeLei.url)
        return ChatModel(
            learner: learner, account: AccountModel(learner: learner, backend: nil, place: nil), backend: backend,
            transport: lei.transport, directory: directory, guest: ChatGuest(), saveGuest: saveGuest
        )
    }

    @Test func aReplyIsKeptAndCounted() async throws {
        let learner = try makeLearner(in: directory)
        var saved: ChatGuest?
        let chat = try makeChat(learner) { saved = $0 }
        #expect(!chat.showsComposer)
        guard case .answered(let reply) = await chat.start() else { Issue.record("Léi did not answer"); return }
        #expect(reply.line?.pinyin == "nǐ hǎo!" && chat.showsComposer && !chat.isShown(chat.session.turns[0]))
        #expect(chat.remaining == 2 && saved?.used == 1)
        #expect(try makeChat(learner).session == chat.session)
    }

    @Test func aMessageWithoutAnAnswerCanBeSentAgain() async throws {
        let chat = try makeChat(makeLearner(in: directory))
        await lei.fail()
        chat.ask(about: "你好")
        let question = chat.draft
        #expect(await chat.sendDraft() == .unanswered)
        #expect(chat.draft == question && chat.failure == .unavailable && chat.session.turns.isEmpty && !chat.isBusy)
    }

    @Test func aReplyNeverReachesAnotherConversation() async throws {
        let learner = try makeLearner(in: directory)
        let chat = try makeChat(learner)
        await lei.hold()
        chat.draft = "你好"
        let sending = Task { await chat.sendDraft() }
        while chat.pending == nil { await Task.yield() }
        chat.draft = "half a message"
        learner.locale = .es
        #expect(chat.pending == nil && chat.draft.isEmpty)
        // The request may not have reached the server yet.
        try await Task.sleep(for: .milliseconds(50))
        await lei.release()
        #expect(await sending.value == .abandoned)
        #expect(chat.session.turns.isEmpty && !chat.isBusy)
    }
}

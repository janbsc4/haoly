import Foundation
import Testing

@testable import HaolyCore

/// These run against the Firebase emulators, with the real `firestore.rules`:
///
///     npm run test:mac-sync
private let emulators: Backend? = {
    let environment = ProcessInfo.processInfo.environment
    guard let auth = environment["FIREBASE_AUTH_EMULATOR_HOST"], let store = environment["FIRESTORE_EMULATOR_HOST"]
    else { return nil }
    return Backend(
        apiKey: "emulator", projectId: "demo-yuwenke", authURL: URL(string: "http://\(auth)"),
        firestoreURL: URL(string: "http://\(store)")
    )
}()

private final class MemorySecret: SecretStore, @unchecked Sendable {
    private var secret: String?
    func read() -> String? { secret }
    func write(_ secret: String?) { self.secret = secret }
}

/// A Mac with the app on it.
@MainActor private final class Device: StudyOwner {
    var state = LearnerState(firstPackId: "CP001")
    let secret = MemorySecret()
    let client: AccountClient
    let units: [StudyUnit]
    let library: Library
    var engine: SyncEngine?

    init() throws {
        library = try loadLibrary()
        units = StudyRules.createStudyUnits(library.cards)
        client = AccountClient(backend: try #require(emulators), secrets: secret)
    }

    func replaceState(_ state: LearnerState) { self.state = state }

    func join(_ account: Account) async throws {
        let engine = SyncEngine(
            backend: try #require(emulators), account: client, uid: account.uid, cards: library.cards, owner: self
        )
        state = try await engine.join(guest: state)
        self.engine = engine
        await engine.sync()
        #expect(engine.status == .synced)
    }

    func signIn(_ email: String) async throws { try await join(client.signIn(email: email, password: "secret1")) }

    func answer(_ index: Int, _ status: ProgressStatus, _ outcome: RecallOutcome) {
        state.record(units[index], status: status, outcome: outcome, now: Int(Date.now.timeIntervalSince1970 * 1000))
    }

    func status(_ index: Int) -> ProgressStatus? { state.progress[units[index].key]?.status }

    func sync(_ pass: SyncEngine.Pass = .exchange) async {
        await engine?.sync(pass)
        #expect(engine?.status == .synced)
        #expect(state.isSynced)
    }
}

@MainActor @Suite(.enabled(if: emulators != nil), .serialized) struct AccountTests {
    private let email = "learner-\(UUID().uuidString.lowercased())@example.com"

    @Test func aGuestsStudyMovesIntoTheirNewAccountAndToOtherDevices() async throws {
        let first = try Device()
        first.answer(0, .known, .recalled)
        first.answer(1, .learning, .missed)
        first.state.toggleFavorite(first.units[4].card, now: 1_000)
        first.state.openPack("CP003", now: 1_000)
        let account = try await first.client.createAccount(email: email, password: "secret1", locale: .en)
        #expect(account.email == email && account.hasPassword && !account.isEmailVerified)
        try await first.join(account)
        #expect(first.state.isSynced)

        let second = try Device()
        second.answer(2, .learning, .recalled)
        try await second.signIn(email)
        #expect(second.status(0) == .known && second.status(1) == .learning && second.status(2) == .learning)
        #expect(second.state.progress[second.units[1].key]?.lapses == 1)
        #expect(second.state.isFavorite(second.units[4].card))
        #expect(second.state.openPackIds == ["CP001", "CP003"])
        // Both devices' answers of today count, each in its own record.
        #expect(second.state.studyDays.values.map(\.answered).sorted() == [1, 2])

        // Both keep changing; the newer answer wins.
        first.answer(3, .learning, .missed)
        await first.sync(.send)
        #expect(first.status(2) == nil)
        await first.sync()
        #expect(first.status(2) == .learning)
        try await Task.sleep(for: .milliseconds(5))
        second.answer(3, .known, .recalled)
        second.state.openPack("CP005", now: 2_000)
        await second.sync()
        await first.sync()
        #expect(first.status(3) == .known)
        #expect(first.state.openPackIds == ["CP001", "CP003", "CP005"])
        #expect(first.state.studyDays.mapValues(\.answered) == second.state.studyDays.mapValues(\.answered))

        // Taking an answer back also reaches the account, although its count goes down.
        let unit = first.units[7].key
        let saved = first.state.savedAnswer(unit)
        first.answer(7, .learning, .missed)
        await first.sync(.send)
        first.state.restore(saved)
        await first.sync(.send)
        await second.sync()
        #expect(second.state.studyDays.values.map(\.answered).sorted() == [2, 3])
    }

    @Test func startingOverReachesOtherDevicesButKeepsWhatCameAfter() async throws {
        let first = try Device()
        first.answer(0, .known, .recalled)
        try await first.join(first.client.createAccount(email: email, password: "secret1", locale: .es))
        let second = try Device()
        try await second.signIn(email)

        try await first.engine?.startOver(firstPackId: "CP001")
        #expect(first.state.progress.isEmpty && first.state.studyDays.isEmpty)
        try await Task.sleep(for: .milliseconds(5))
        second.answer(6, .learning, .recalled)
        // The server refuses it for being from before the reset, so this reads that first.
        await second.sync(.send)
        #expect(second.status(0) == nil && second.status(6) == .learning)
        #expect(second.state.studyDays.isEmpty)
        await first.sync()
        #expect(first.status(6) == .learning && first.status(0) == nil)

        // A guest who studied after the reset keeps it when signing in.
        let third = try Device()
        third.answer(8, .known, .recalled)
        try await third.signIn(email)
        #expect(third.status(8) == .known && third.status(6) == .learning)
    }

    @Test func deletingTheAccountLeavesNothingAndLocksOutOtherDevices() async throws {
        let first = try Device()
        first.answer(0, .known, .recalled)
        try await first.join(first.client.createAccount(email: email, password: "secret1", locale: .en))
        let second = try Device()
        try await second.signIn(email)

        try await first.engine?.deleteAccount(remindersURL: nil)
        #expect(await !first.client.isSignedIn)
        #expect(first.secret.read() == nil)
        await #expect(throws: AccountError.wrongCredentials) {
            try await first.client.signIn(email: email, password: "secret1")
        }
        second.answer(5, .known, .recalled)
        await second.engine?.sync()
        #expect(second.engine?.status == .failed)
    }

    @Test func theSignInSurvivesARestart() async throws {
        let device = try Device()
        _ = try await device.client.createAccount(email: email, password: "secret1", locale: .en)
        let restarted = AccountClient(backend: try #require(emulators), secrets: device.secret)
        #expect(try await restarted.account().email == email)
    }

    @Test func aGoogleAccountCanBeCreatedAndGainAPassword() async throws {
        let device = try Device()
        // The emulator accepts Google's claims unsigned.
        let google = #"{"sub":"\#(UUID().uuidString)","email":"\#(email)","email_verified":true}"#
        let account = try await device.client.signIn(googleIdToken: google)
        #expect(account.hasGoogle && !account.hasPassword)
        #expect(try await device.client.addPassword("secret1").hasPassword)
        #expect(try await device.client.signIn(email: email, password: "secret1").uid == account.uid)
    }

    @Test func mistakesAreNamed() async throws {
        let client = try Device().client
        await #expect(throws: AccountError.weakPassword) {
            try await client.createAccount(email: email, password: "123", locale: .en)
        }
        _ = try await client.createAccount(email: email, password: "secret1", locale: .en)
        await #expect(throws: AccountError.couldNotCreate) {
            try await client.createAccount(email: email, password: "secret1", locale: .en)
        }
        await #expect(throws: AccountError.wrongCredentials) {
            try await client.signIn(email: email, password: "secret2")
        }
        try await client.sendPasswordReset(email: "nobody-\(email)", locale: .en)
        await #expect(throws: AccountError.signedOut) { try await Device().client.idToken() }
    }
}

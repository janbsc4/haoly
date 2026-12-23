import Foundation
import HaolyCore
import Network
import Observation

/// Who is studying: a guest, or someone whose progress follows them to other devices.
@Observable
final class AccountModel {
    private(set) var account: Account?
    private(set) var engine: SyncEngine?
    /// The session ended somewhere else, such as by changing the password on another device.
    private(set) var mustSignInAgain = false
    /// Whether the sign-in sheet is showing.
    var isSigningIn = false

    @ObservationIgnored let client: AccountClient?
    @ObservationIgnored private let backend: Backend?
    @ObservationIgnored private let study: StudyModel
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private let google = GoogleSignIn()
    @ObservationIgnored private let connection = NWPathMonitor()
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var refreshing: Task<Void, Never>?

    /// Without a directory there are no accounts, for measuring and for pictures.
    init(study: StudyModel, backend: Backend?, directory: URL?) {
        self.study = study
        let backend = directory == nil ? nil : backend
        self.backend = backend
        self.directory = directory
        client = backend.flatMap { backend in
            directory.map { AccountClient(backend: backend, secrets: SealedSecret(file: $0.appending(path: "sign-in.sealed"))) }
        }
        study.onChange = { [weak self] in self?.sendSoon() }
        if let uid = study.uid, let saved = directory.flatMap(Self.savedAccount), saved.uid == uid { begin(saved) }
    }

    /// Whether this build can have accounts at all.
    var isAvailable: Bool { client != nil }
    var offersGoogle: Bool { backend?.googleClientId != nil }

    // MARK: The account on this Mac

    private static func accountFile(_ directory: URL) -> URL { directory.appending(path: "account.json") }

    static func savedAccount(_ directory: URL) -> Account? {
        (try? Data(contentsOf: accountFile(directory))).flatMap { try? JSONDecoder().decode(Account.self, from: $0) }
    }

    private func remember(_ account: Account?) {
        self.account = account
        guard let accountFile = directory.map(Self.accountFile) else { return }
        if let account {
            try? JSONEncoder().encode(account).write(to: accountFile, options: .atomic)
        } else {
            try? FileManager.default.removeItem(at: accountFile)
        }
    }

    private func begin(_ account: Account) {
        self.account = account
        engine = makeEngine(account)
    }

    private func makeEngine(_ account: Account) -> SyncEngine? {
        guard let backend, let client else { return nil }
        let engine = SyncEngine(
            backend: backend, account: client, uid: account.uid, cards: study.library.cards, owner: study
        )
        engine.onSignedOut = { [weak self] in self?.mustSignInAgain = true }
        return engine
    }

    // MARK: Keeping in step

    /// Starts watching the connection. Called once the window is up.
    func start() {
        guard isAvailable else { return }
        connection.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied, let self else { return }
            Task { @MainActor in self.refresh() }
        }
        connection.start(queue: .global(qos: .utility))
    }

    /// Reads what other devices changed. Called when the app comes to the front.
    func refresh() {
        guard let engine, refreshing == nil else { return }
        refreshing = Task {
            await engine.sync()
            if account?.isEmailVerified == false { try? await reload() }
            // Coming back a moment later has nothing new to read.
            if engine.status == .synced { try? await Task.sleep(for: .seconds(30)) }
            refreshing = nil
        }
    }

    /// Sends a few answers at a time instead of each one alone.
    private func sendSoon() {
        guard let engine, sending == nil else { return }
        sending = Task {
            try? await Task.sleep(for: .seconds(5))
            sending = nil
            await engine.sync(.send)
        }
    }

    func syncNow() { Task { await engine?.sync() } }

    private func reload() async throws {
        guard let client else { return }
        remember(try await client.account())
    }

    // MARK: Signing in

    func signIn(email: String, password: String) async throws {
        try await finish { try await $0.signIn(email: email, password: password) }
    }

    func createAccount(email: String, password: String) async throws {
        let locale = study.locale
        try await finish { try await $0.createAccount(email: email, password: password, locale: locale) }
    }

    /// Returns false when the learner changed their mind.
    func signInWithGoogle() async throws -> Bool {
        guard let token = try await googleToken() else { return false }
        try await finish { try await $0.signIn(googleIdToken: token) }
        return true
    }

    private func googleToken() async throws -> String? {
        guard let clientId = backend?.googleClientId else { return nil }
        return try await google.idToken(clientId: clientId)
    }

    /// Joins the account with what was studied on this Mac. A failure leaves everything as it was.
    private func finish(_ signIn: (AccountClient) async throws -> Account) async throws {
        guard let client else { throw AccountError.generic }
        let account = try await signIn(client)
        // What belongs to one account must not end up in another.
        let own = study.uid == nil || study.uid == account.uid ? study.state : study.freshState
        guard let engine = makeEngine(account) else { return }
        do {
            let joined = try await engine.join(guest: own)
            remember(account)
            study.adopt(joined, uid: account.uid)
        } catch {
            await client.signOut()
            if self.account != nil { mustSignInAgain = true }
            throw Self.friendly(error)
        }
        self.engine = engine
        mustSignInAgain = false
        syncNow()
    }

    func sendPasswordReset(email: String) async throws {
        try await client?.sendPasswordReset(email: email, locale: study.locale)
    }

    func sendVerification() async throws { try await client?.sendVerification(locale: study.locale) }

    /// Returns false, having done nothing, when some answers have not reached the account
    /// yet and `discarding` does not allow for losing them.
    func signOut(discarding: Bool = false) async -> Bool {
        if !study.state.isSynced, !discarding {
            await engine?.sync()
            guard study.state.isSynced else { return false }
        }
        await client?.signOut()
        leaveAccount()
        return true
    }

    private func leaveAccount() {
        sending?.cancel()
        sending = nil
        engine = nil
        mustSignInAgain = false
        if let uid = account?.uid, let directory { ChatModel.deleteConversations(of: uid, in: directory) }
        remember(nil)
        study.adopt(study.freshState, uid: nil)
    }

    // MARK: Account settings

    func changePassword(current: String, new: String) async throws {
        guard let client, let account else { return }
        remember(try await client.changePassword(email: account.email, current: current, new: new))
    }

    func addPassword(_ password: String) async throws {
        guard let client else { return }
        remember(try await client.addPassword(password))
    }

    func connectGoogle() async throws -> Bool {
        guard let client, let token = try await googleToken() else { return false }
        remember(try await client.connectGoogle(idToken: token))
        return true
    }

    func startOver() async throws {
        guard let engine else { return study.resetStudy() }
        do {
            try await engine.startOver(firstPackId: study.library.packs[0].id)
        } catch {
            throw Self.friendly(error)
        }
    }

    /// Proves again who is deleting the account. Signing in as someone else proves nothing.
    func confirmIdentity(password: String?) async throws -> Bool {
        guard let client, let account else { return false }
        if let password {
            _ = try await client.signIn(email: account.email, password: password)
            return true
        }
        guard let token = try await googleToken() else { return false }
        guard try await client.signIn(googleIdToken: token).uid == account.uid else {
            await client.signOut()
            mustSignInAgain = true
            throw AccountError.wrongCredentials
        }
        return true
    }

    func deleteAccount() async throws {
        guard let engine else { return }
        do {
            try await engine.deleteAccount(remindersURL: backend?.remindersURL)
        } catch {
            throw Self.friendly(error)
        }
        leaveAccount()
    }

    private static func friendly(_ error: any Error) -> any Error {
        switch error {
        case is AccountError: error
        case CloudError.offline, is URLError: AccountError.offline
        default: AccountError.generic
        }
    }
}

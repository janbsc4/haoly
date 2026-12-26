import Foundation
import HaolyCore
import Observation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A guest, or someone whose progress follows them to other devices. The Mac app's
/// `AccountModel` without its windows.
final class AccountModel {
    private(set) var account: Account?
    private(set) var engine: SyncEngine?
    /// The session ended somewhere else, such as by changing the password on another device.
    private(set) var mustSignInAgain = false
    let client: AccountClient?
    private let backend: Backend?
    private let learner: Learner
    private let onChange: () -> Void
    private var sending: Task<Void, Never>?
    private var refreshing: Task<Void, Never>?

    init(learner: Learner, backend: Backend?, secrets: any SecretStore, onChange: @escaping () -> Void) {
        self.learner = learner
        self.backend = backend
        self.onChange = onChange
        client = backend.map { AccountClient(backend: $0, secrets: secrets) }
        learner.onChange = { [weak self] in self?.sendSoon() }
        if let uid = learner.uid, let saved = Self.savedAccount(learner.directory), saved.uid == uid {
            account = saved
            engine = makeEngine(saved)
        }
    }

    var googleClientId: String? { backend?.googleClientId }

    // MARK: The account on this computer

    private static func file(_ directory: URL) -> URL { directory.appending(path: "account.json") }

    static func savedAccount(_ directory: URL) -> Account? {
        (try? Data(contentsOf: file(directory))).flatMap { try? JSONDecoder().decode(Account.self, from: $0) }
    }

    private func remember(_ account: Account?) {
        self.account = account
        let file = Self.file(learner.directory)
        if let account {
            try? JSONEncoder().encode(account).write(to: file, options: .atomic)
        } else {
            try? FileManager.default.removeItem(at: file)
        }
    }

    private func makeEngine(_ account: Account) -> SyncEngine? {
        guard let backend, let client else { return nil }
        let engine = SyncEngine(
            backend: backend, account: client, uid: account.uid, cards: learner.library.cards, owner: learner
        )
        engine.onSignedOut = { [weak self] in
            self?.mustSignInAgain = true
            self?.onChange()
        }
        follow(engine)
        return engine
    }

    /// Tells the interface each time the state of the sync changes.
    private func follow(_ engine: SyncEngine) {
        withObservationTracking { _ = engine.status } onChange: { [weak self, weak engine] in
            Task { @MainActor in
                guard let self, let engine, engine === self.engine else { return }
                self.follow(engine)
                self.onChange()
            }
        }
    }

    // MARK: Keeping in step

    /// Reads what other devices changed. Called when the window comes to the front.
    func refresh() {
        guard let engine, refreshing == nil else { return }
        refreshing = Task {
            await engine.sync()
            if account?.isEmailVerified == false, let account = try? await client?.account() { remember(account) }
            onChange()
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

    // MARK: Signing in

    /// Joins the account with what was studied on this computer. A failure leaves everything as it was.
    func finish(_ signIn: (AccountClient) async throws -> Account) async throws {
        guard let client else { throw AccountError.generic }
        let account = try await signIn(client)
        // What belongs to one account must not end up in another.
        let own = learner.uid == nil || learner.uid == account.uid ? learner.state : learner.freshState
        guard let engine = makeEngine(account) else { return }
        do {
            let joined = try await engine.join(guest: own)
            remember(account)
            learner.adopt(joined, uid: account.uid)
        } catch {
            await client.signOut()
            if self.account != nil { mustSignInAgain = true }
            throw Self.friendly(error)
        }
        self.engine = engine
        mustSignInAgain = false
        syncNow()
    }

    /// Returns false, having done nothing, when some answers have not reached the account
    /// yet and `discarding` does not allow for losing them.
    func signOut(discarding: Bool) async -> Bool {
        if !learner.state.isSynced, !discarding {
            await engine?.sync()
            guard learner.state.isSynced else { return false }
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
        if let uid = account?.uid { ChatModel.deleteConversations(of: uid, in: learner.directory) }
        remember(nil)
        learner.adopt(learner.freshState, uid: nil)
    }

    // MARK: Account settings

    /// Changes something about the sign-in and keeps the account as it is afterwards.
    func update(_ change: (AccountClient) async throws -> Account) async throws {
        guard let client else { throw AccountError.generic }
        remember(try await change(client))
    }

    func startOver() async throws {
        guard let engine else { return learner.startOver() }
        do {
            try await engine.startOver(firstPackId: learner.library.packs[0].id)
        } catch {
            throw Self.friendly(error)
        }
    }

    /// Proves again who is deleting the account. Signing in as someone else proves nothing.
    func confirmIdentity(_ signIn: (AccountClient) async throws -> Account) async throws {
        guard let client, let account else { throw AccountError.generic }
        guard try await signIn(client).uid == account.uid else {
            await client.signOut()
            mustSignInAgain = true
            throw AccountError.wrongCredentials
        }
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

    // MARK: Google

    /// Trades the code Google's page sent back for proof of who the learner is.
    func googleToken(code: String, verifier: String, redirect: String) async throws -> String {
        struct Tokens: Decodable { let id_token: String }
        guard let clientId = googleClientId else { throw AccountError.generic }
        var form = URLComponents()
        form.queryItems = [
            .init(name: "code", value: code), .init(name: "client_id", value: clientId),
            .init(name: "redirect_uri", value: redirect), .init(name: "code_verifier", value: verifier),
            .init(name: "grant_type", value: "authorization_code"),
        ]
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        // The one character a query may hold but a form reads as a space.
        request.httpBody = form.percentEncodedQuery.map { Data($0.replacing("+", with: "%2B").utf8) }
        let answer: Answer
        do { answer = try await Transport.live.send(request) } catch { throw AccountError.offline }
        guard answer.isSuccess else { throw AccountError.generic }
        return try JSONDecoder().decode(Tokens.self, from: answer.body).id_token
    }
}

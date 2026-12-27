import Foundation
import Observation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A guest, or someone whose progress follows them to other devices.
@MainActor @Observable public final class AccountModel {
    /// Where an app keeps who is signed in.
    public struct Place {
        let directory: URL
        let secrets: any SecretStore

        public init(directory: URL, secrets: any SecretStore) {
            self.directory = directory
            self.secrets = secrets
        }
    }

    /// What signing in does with what a guest studied here, when the account has something of its
    /// own. An account without any always receives it.
    public enum GuestStudy: String, Sendable { case join, discard }

    public private(set) var account: Account?
    public private(set) var engine: SyncEngine?
    /// The session ended somewhere else, such as by changing the password on another device.
    public private(set) var mustSignInAgain = false
    /// Whether the learner is being asked to sign in.
    public var isSigningIn = false

    @ObservationIgnored let client: AccountClient?
    @ObservationIgnored private let learner: LearnerModel
    @ObservationIgnored private let backend: Backend?
    @ObservationIgnored private let transport: Transport
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var refreshing: Task<Void, Never>?

    /// Without a backend or a place there are no accounts.
    public init(learner: LearnerModel, backend: Backend?, transport: Transport = .live, place: Place?) {
        self.learner = learner
        self.backend = place == nil ? nil : backend
        self.transport = transport
        directory = place?.directory
        client = if let backend, let place {
            AccountClient(backend: backend, transport: transport, secrets: place.secrets)
        } else {
            nil
        }
        learner.onChange = { [weak self] in self?.sendSoon() }
        if let uid = learner.uid, let saved = directory.flatMap(Self.savedAccount), saved.uid == uid {
            account = saved
            engine = makeEngine(saved)
        }
    }

    /// Whether this build can have accounts at all.
    public var isAvailable: Bool { client != nil }
    /// The app's name at Google, or nil when it does not offer signing in with it.
    public var googleClientId: String? { backend?.googleClientId }

    // MARK: The account on this computer

    private static func file(_ directory: URL) -> URL { directory.appending(path: "account.json") }

    public static func savedAccount(_ directory: URL) -> Account? {
        (try? Data(contentsOf: file(directory))).flatMap { try? JSONDecoder().decode(Account.self, from: $0) }
    }

    private func remember(_ account: Account?) {
        self.account = account
        guard let file = directory.map(Self.file) else { return }
        if let account {
            try? JSONEncoder().encode(account).write(to: file, options: .atomic)
        } else {
            try? FileManager.default.removeItem(at: file)
        }
    }

    private func makeEngine(_ account: Account) -> SyncEngine? {
        guard let backend, let client else { return nil }
        let engine = SyncEngine(
            backend: backend, transport: transport, account: client, uid: account.uid, cards: learner.library.cards,
            owner: learner
        )
        engine.onSignedOut = { [weak self] in self?.mustSignInAgain = true }
        return engine
    }

    // MARK: Keeping in step

    /// Reads what other devices changed. Called when the app comes to the front or back online.
    public func refresh() {
        guard let engine, refreshing == nil else { return }
        refreshing = Task {
            await engine.sync()
            // They may have verified their address meanwhile, or signed out.
            if account?.isEmailVerified == false, let fresh = try? await client?.account(), fresh.uid == account?.uid {
                remember(fresh)
            }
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

    public func syncNow() { Task { await engine?.sync() } }

    // MARK: Signing in

    /// Whether signing in has anything to ask about: a guest studied here.
    public var hasGuestStudy: Bool { learner.uid == nil && learner.state.hasStudied }

    public func signIn(email: String, password: String, guest: GuestStudy) async throws {
        try await join(guest) { try await $0.signIn(email: email, password: password) }
    }

    public func createAccount(email: String, password: String) async throws {
        let locale = learner.locale
        try await join(.join) { try await $0.createAccount(email: email, password: password, locale: locale) }
    }

    public func signIn(googleIdToken token: String, guest: GuestStudy) async throws {
        try await join(guest) { try await $0.signIn(googleIdToken: token) }
    }

    /// Joins the account with what was studied on this computer. A failure leaves everything as it was.
    private func join(_ guest: GuestStudy, _ signIn: (AccountClient) async throws -> Account) async throws {
        guard let client else { throw AccountError.generic }
        let account = try await signIn(client)
        // What belongs to one account must not end up in another.
        let own = learner.uid == nil || learner.uid == account.uid ? learner.state : learner.freshState
        guard let engine = makeEngine(account) else { return }
        do {
            // Only a guest's: what is left here of the same account always belongs to it.
            let discards = guest == .discard && learner.uid == nil
            let joined = try await engine.join(guest: own, orOnly: discards ? learner.freshState : nil)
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

    public func sendPasswordReset(email: String) async throws {
        try await client?.sendPasswordReset(email: email, locale: learner.locale)
    }

    public func sendVerification() async throws { try await client?.sendVerification(locale: learner.locale) }

    /// Returns false, having done nothing, when some answers have not reached the account
    /// yet and `discarding` does not allow for losing them.
    public func signOut(discarding: Bool = false) async -> Bool {
        if !learner.state.isSynced, !discarding {
            await engine?.sync()
            guard learner.state.isSynced else { return false }
        }
        await client?.signOut()
        leave()
        return true
    }

    private func leave() {
        sending?.cancel()
        sending = nil
        engine = nil
        mustSignInAgain = false
        if let uid = account?.uid, let directory { ChatSession.deleteAll(of: uid, in: directory) }
        remember(nil)
        learner.adopt(learner.freshState, uid: nil)
    }

    // MARK: Account settings

    public func changePassword(current: String, new: String) async throws {
        guard let client, let account else { throw AccountError.generic }
        remember(try await client.changePassword(email: account.email, current: current, new: new))
    }

    public func addPassword(_ password: String) async throws {
        guard let client else { throw AccountError.generic }
        remember(try await client.addPassword(password))
    }

    public func connectGoogle(idToken: String) async throws {
        guard let client else { throw AccountError.generic }
        remember(try await client.connectGoogle(idToken: idToken))
    }

    /// A guest starts over on this computer, an account everywhere.
    public func startOver() async throws {
        guard let engine else { return learner.startOver() }
        do {
            try await engine.startOver(firstPackId: learner.library.packs[0].id)
        } catch {
            throw Self.friendly(error)
        }
    }

    public func confirmIdentity(password: String) async throws {
        let email = account?.email ?? ""
        try await confirm { try await $0.signIn(email: email, password: password) }
    }

    public func confirmIdentity(googleIdToken token: String) async throws {
        try await confirm { try await $0.signIn(googleIdToken: token) }
    }

    /// Proves again who is deleting the account. Signing in as someone else proves nothing.
    private func confirm(_ signIn: (AccountClient) async throws -> Account) async throws {
        guard let client, let account else { throw AccountError.generic }
        guard try await signIn(client).uid == account.uid else {
            await client.signOut()
            mustSignInAgain = true
            throw AccountError.wrongCredentials
        }
    }

    public func deleteAccount() async throws {
        guard let engine else { return }
        do {
            try await engine.deleteAccount(remindersURL: backend?.remindersURL, transport: transport)
        } catch {
            throw Self.friendly(error)
        }
        leave()
    }

    private static func friendly(_ error: any Error) -> any Error {
        switch error {
        case is AccountError: error
        case CloudError.offline, is URLError: AccountError.offline
        default: AccountError.generic
        }
    }

    // MARK: Google

    /// Trades the code Google's page sent back for proof of who the learner is. No secret is
    /// needed: https://developers.google.com/identity/protocols/oauth2/native-app
    public func googleIdToken(code: String, verifier: String, redirect: String) async throws -> String {
        struct Tokens: Decodable { let id_token: String }
        guard let googleClientId else { throw AccountError.generic }
        var form = URLComponents()
        form.queryItems = [
            .init(name: "code", value: code), .init(name: "client_id", value: googleClientId),
            .init(name: "redirect_uri", value: redirect), .init(name: "code_verifier", value: verifier),
            .init(name: "grant_type", value: "authorization_code"),
        ]
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        // The one character a query may hold but a form reads as a space.
        request.httpBody = form.percentEncodedQuery.map { Data($0.replacing("+", with: "%2B").utf8) }
        let answer: Answer
        do { answer = try await transport.send(request) } catch { throw AccountError.offline }
        guard answer.isSuccess else { throw AccountError.generic }
        return try JSONDecoder().decode(Tokens.self, from: answer.body).id_token
    }
}

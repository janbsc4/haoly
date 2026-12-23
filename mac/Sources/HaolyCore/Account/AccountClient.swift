import Foundation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Who is signed in.
public struct Account: Codable, Equatable, Sendable {
    public let uid: String
    public let email: String
    public let name: String?
    public let isEmailVerified: Bool
    public let hasPassword: Bool
    public let hasGoogle: Bool
}

/// What went wrong, in the terms the interface explains it. Wrong password and
/// unknown address are one case, so nobody can find out who has an account.
public enum AccountError: Error, Equatable, Sendable {
    case wrongCredentials, weakPassword, invalidEmail, tooManyAttempts, offline
    case couldNotCreate, credentialInUse, needsRecentSignIn, signedOut, generic
    /// The study data is gone but the sign-in is not.
    case deletionIncomplete
}

/// Keeps the one secret that signs the learner in again after a restart.
public protocol SecretStore: Sendable {
    func read() -> String?
    func write(_ secret: String?) throws
}

/// Signs in to Firebase over its public web API, so the app needs no Firebase SDK.
public actor AccountClient {
    private let backend: Backend
    private let transport: Transport
    private let secrets: any SecretStore

    private struct Tokens {
        var refresh: String
        var id: String?
        var expiresAt = Date.distantPast
    }

    /// Read when first needed, off the main thread: unlocking the secret takes a moment.
    private lazy var tokens = secrets.read().map { Tokens(refresh: $0) }
    private var refreshing: Task<String, any Error>?

    public init(backend: Backend, transport: Transport = .live, secrets: any SecretStore) {
        self.backend = backend
        self.transport = transport
        self.secrets = secrets
    }

    public var isSignedIn: Bool { tokens != nil }

    // MARK: Signing in

    /// Also asks Firebase to send the verification email. The account exists
    /// either way, and a failed email can be sent again.
    public func createAccount(email: String, password: String, locale: AppLocale) async throws -> Account {
        keep(try await call("accounts:signUp", Credentials(email: email, password: password)))
        try? await sendVerification(locale: locale)
        return try await account()
    }

    public func signIn(email: String, password: String) async throws -> Account {
        keep(try await call("accounts:signInWithPassword", Credentials(email: email, password: password)))
        return try await account()
    }

    public func signIn(googleIdToken: String) async throws -> Account {
        keep(try await callGoogle(googleIdToken, linkingTo: nil))
        return try await account()
    }

    public func signOut() {
        tokens = nil
        refreshing = nil
        try? secrets.write(nil)
    }

    /// Succeeds for unknown addresses too, so the form cannot confirm who has an account.
    public func sendPasswordReset(email: String, locale: AppLocale) async throws {
        do {
            let _: Empty = try await call(
                "accounts:sendOobCode", EmailRequest(requestType: "PASSWORD_RESET", email: email, locale), locale: locale
            )
        } catch AccountError.wrongCredentials {}
    }

    public func sendVerification(locale: AppLocale) async throws {
        let request = EmailRequest(requestType: "VERIFY_EMAIL", idToken: try await idToken(), locale)
        let _: Empty = try await call("accounts:sendOobCode", request, locale: locale)
    }

    // MARK: The account

    /// Reads the account afresh, for example after the learner verified their address.
    public func account() async throws -> Account {
        struct Lookup: Decodable {
            struct User: Decodable {
                struct Provider: Decodable { let providerId: String }
                let localId: String
                let email, displayName: String?
                let emailVerified: Bool?
                let providerUserInfo: [Provider]?
            }
            let users: [User]?
        }
        let lookup: Lookup = try await call("accounts:lookup", TokenRequest(idToken: try await idToken()))
        guard let user = lookup.users?.first else { throw AccountError.signedOut }
        let providers = Set((user.providerUserInfo ?? []).map(\.providerId))
        return Account(
            uid: user.localId, email: user.email ?? "", name: user.displayName,
            isEmailVerified: user.emailVerified ?? false,
            hasPassword: providers.contains("password"), hasGoogle: providers.contains("google.com")
        )
    }

    public func changePassword(email: String, current: String, new: String) async throws -> Account {
        _ = try await signIn(email: email, password: current)
        return try await addPassword(new)
    }

    /// Lets an account that signs in with Google use its address and a password too.
    public func addPassword(_ password: String) async throws -> Account {
        struct Request: Encodable {
            let idToken, password: String
            let returnSecureToken = true
        }
        keep(try await call("accounts:update", Request(idToken: try await idToken(), password: password)))
        return try await account()
    }

    public func connectGoogle(idToken google: String) async throws -> Account {
        keep(try await callGoogle(google, linkingTo: try await idToken()))
        return try await account()
    }

    /// When the learner last proved who they are, from the current token.
    public func lastSignIn() async throws -> Date {
        struct Claims: Decodable { let auth_time: Double }
        let parts = try await idToken(refresh: true).split(separator: ".")
        guard parts.count >= 2, let payload = Data(base64URL: String(parts[1])),
              let claims = try? JSONDecoder().decode(Claims.self, from: payload) else { throw AccountError.generic }
        return Date(timeIntervalSince1970: claims.auth_time)
    }

    /// Removes the sign-in itself. The study data must be gone by then.
    public func deleteSignIn() async throws {
        let _: Empty = try await call("accounts:delete", TokenRequest(idToken: try await idToken()))
        signOut()
    }

    // MARK: Tokens

    /// A token that lasts at least another minute.
    public func idToken(refresh: Bool = false) async throws -> String {
        guard let tokens else { throw AccountError.signedOut }
        if !refresh, let id = tokens.id, tokens.expiresAt > .now + 60 { return id }
        // Requests that need a token at the same time share one refresh.
        if let refreshing { return try await refreshing.value }
        let task = Task { try await self.requestToken(tokens.refresh) }
        refreshing = task
        defer { refreshing = nil }
        return try await task.value
    }

    private func requestToken(_ refresh: String) async throws -> String {
        struct Response: Decodable { let id_token, refresh_token, expires_in: String }
        var request = URLRequest(url: backend.token)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let value = refresh.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? refresh
        request.httpBody = Data("grant_type=refresh_token&refresh_token=\(value)".utf8)
        let response: Response = try await answer(request)
        // Signing out while this was on its way must win.
        guard tokens?.refresh == refresh else { throw AccountError.signedOut }
        keep(SignedIn(idToken: response.id_token, refreshToken: response.refresh_token, expiresIn: response.expires_in))
        return response.id_token
    }

    private func keep(_ response: SignedIn) {
        // Changing a password without new tokens leaves the old ones in use.
        guard let id = response.idToken, let refresh = response.refreshToken else { return }
        // Without a place to keep it, the learner is signed in until the app quits.
        if tokens?.refresh != refresh { try? secrets.write(refresh) }
        tokens = Tokens(
            refresh: refresh, id: id, expiresAt: .now + (response.expiresIn.flatMap(TimeInterval.init) ?? 3600)
        )
    }

    // MARK: Requests

    private struct Empty: Decodable {}
    private struct TokenRequest: Encodable { let idToken: String }

    private struct Credentials: Encodable {
        let email, password: String
        let returnSecureToken = true
    }

    private struct EmailRequest: Encodable {
        let requestType: String
        var email: String?
        var idToken: String?
        let continueUrl: String

        init(requestType: String, email: String? = nil, idToken: String? = nil, _ locale: AppLocale) {
            self.requestType = requestType
            self.email = email
            self.idToken = idToken
            continueUrl = "https://haoly.app/study/\(locale.rawValue)/"
        }
    }

    private struct SignedIn: Decodable {
        var idToken: String?
        var refreshToken: String?
        var expiresIn: String?
        /// Google signs in, but the address belongs to an account with another sign-in method.
        var needConfirmation: Bool?
        var errorMessage: String?
    }

    private func callGoogle(_ googleIdToken: String, linkingTo idToken: String?) async throws -> SignedIn {
        struct Request: Encodable {
            let postBody: String
            let idToken: String?
            let requestUri = "http://localhost"
            let returnSecureToken = true
            let returnIdpCredential = true
        }
        let response: SignedIn = try await call(
            "accounts:signInWithIdp", Request(postBody: "id_token=\(googleIdToken)&providerId=google.com", idToken: idToken)
        )
        if response.needConfirmation == true || response.errorMessage != nil { throw AccountError.credentialInUse }
        return response
    }

    private func call<Response: Decodable>(
        _ path: String, _ body: some Encodable, locale: AppLocale? = nil
    ) async throws -> Response {
        var request = try URLRequest.json(backend.auth(path), body: body)
        // The language of the emails Firebase sends.
        if let locale { request.setValue(locale.rawValue, forHTTPHeaderField: "X-Firebase-Locale") }
        return try await answer(request)
    }

    private func answer<Response: Decodable>(_ request: URLRequest) async throws -> Response {
        let answer: Answer
        do {
            answer = try await transport.send(request)
        } catch {
            throw AccountError.offline
        }
        guard answer.isSuccess else {
            let error = Self.error(answer.body)
            if error == .signedOut { signOut() }
            throw error
        }
        guard let response = try? JSONDecoder().decode(Response.self, from: answer.body) else { throw AccountError.generic }
        return response
    }

    private static func error(_ body: Data) -> AccountError {
        struct Failure: Decodable {
            struct Details: Decodable { let message: String }
            let error: Details
        }
        // Such as "WEAK_PASSWORD : Password should be at least 6 characters".
        let code = (try? JSONDecoder().decode(Failure.self, from: body))?.error.message.split(separator: " ").first
        return switch code {
        case "INVALID_LOGIN_CREDENTIALS", "INVALID_PASSWORD", "EMAIL_NOT_FOUND": .wrongCredentials
        case "WEAK_PASSWORD", "MISSING_PASSWORD": .weakPassword
        case "INVALID_EMAIL", "MISSING_EMAIL": .invalidEmail
        case "TOO_MANY_ATTEMPTS_TRY_LATER": .tooManyAttempts
        case "EMAIL_EXISTS": .couldNotCreate
        case "FEDERATED_USER_ID_ALREADY_LINKED": .credentialInUse
        case "CREDENTIAL_TOO_OLD_LOGIN_AGAIN": .needsRecentSignIn
        case "TOKEN_EXPIRED", "USER_NOT_FOUND", "USER_DISABLED", "INVALID_REFRESH_TOKEN", "INVALID_ID_TOKEN": .signedOut
        default: .generic
        }
    }
}

extension Data {
    init?(base64URL text: String) {
        let base64 = text.replacing("-", with: "+").replacing("_", with: "/")
        self.init(base64Encoded: base64 + String(repeating: "=", count: (4 - base64.count % 4) % 4))
    }

    public var base64URL: String {
        base64EncodedString().replacing("+", with: "-").replacing("/", with: "_").replacing("=", with: "")
    }
}

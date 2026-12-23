import AppKit
import AuthenticationServices
import CryptoKit
import HaolyCore

/// Asks Google who the learner is, in the system's own sign-in window. The app sees only
/// the token Google sends back.
///
/// It uses an OAuth client of the iOS type, which needs no secret and no Apple developer
/// account: https://developers.google.com/identity/protocols/oauth2/native-app
final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    /// Nil when the learner closes the window.
    func idToken(clientId: String) async throws -> String? {
        // "123-abc.apps.googleusercontent.com" answers at "com.googleusercontent.apps.123-abc:".
        let scheme = clientId.split(separator: ".").reversed().joined(separator: ".")
        let redirect = "\(scheme):/oauth2redirect"
        let verifier = Self.randomText()
        let state = Self.randomText()
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
        let page = URL(string: "https://accounts.google.com/o/oauth2/v2/auth")!.appending(queryItems: [
            .init(name: "client_id", value: clientId), .init(name: "redirect_uri", value: redirect),
            .init(name: "response_type", value: "code"), .init(name: "scope", value: "openid email profile"),
            .init(name: "code_challenge", value: challenge), .init(name: "code_challenge_method", value: "S256"),
            .init(name: "state", value: state), .init(name: "prompt", value: "select_account"),
        ])
        guard let answer = try await open(page, scheme: scheme) else { return nil }
        let items = URLComponents(url: answer, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let value = { (name: String) in items.first { $0.name == name }?.value }
        guard value("state") == state, let code = value("code") else { throw AccountError.generic }
        return try await exchange(code, clientId: clientId, redirect: redirect, verifier: verifier)
    }

    private func open(_ page: URL, scheme: String) async throws -> URL? {
        try await withCheckedThrowingContinuation { continuation in
            // The system may answer on another thread than the main one.
            let session = ASWebAuthenticationSession(url: page, callback: .customScheme(scheme)) { @Sendable url, error in
                if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                    continuation.resume(returning: nil)
                } else if let url {
                    continuation.resume(returning: url)
                } else {
                    continuation.resume(throwing: AccountError.generic)
                }
            }
            session.presentationContextProvider = self
            self.session = session
            session.start()
        }
    }

    private func exchange(_ code: String, clientId: String, redirect: String, verifier: String) async throws -> String {
        struct Tokens: Decodable { let id_token: String }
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

    private static func randomText() -> String {
        SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }.base64URL
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        NSApp.keyWindow ?? ASPresentationAnchor()
    }
}

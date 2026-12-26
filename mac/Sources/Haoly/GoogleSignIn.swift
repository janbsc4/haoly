import AppKit
import AuthenticationServices
import CryptoKit
import HaolyCore

/// Shows Google's page in the system's own sign-in window. The app sees only the code Google
/// sends back, which `AccountModel` trades for proof of who the learner is.
///
/// It uses an OAuth client of the iOS type, which needs no secret and no Apple developer
/// account: https://developers.google.com/identity/protocols/oauth2/native-app
final class GoogleSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?

    struct Answer { let code, verifier, redirect: String }

    /// Nil when the learner closes the window.
    func ask(clientId: String) async throws -> Answer? {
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
        return Answer(code: code, verifier: verifier, redirect: redirect)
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

    private static func randomText() -> String {
        SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }.base64URL
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        NSApp.keyWindow ?? ASPresentationAnchor()
    }
}

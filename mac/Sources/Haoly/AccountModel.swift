import Foundation
import HaolyCore

/// The steps that take the learner to Google's page.
extension AccountModel {
    /// Returns false when the learner changed their mind, as the next one does.
    func signInWithGoogle(guest: GuestStudy) async throws -> Bool {
        guard let token = try await askGoogle() else { return false }
        try await signIn(googleIdToken: token, guest: guest)
        return true
    }

    func connectGoogle() async throws -> Bool {
        guard let token = try await askGoogle() else { return false }
        try await connectGoogle(idToken: token)
        return true
    }

    /// Asks Google when there is no password.
    func confirmIdentity(password: String?) async throws -> Bool {
        if let password {
            try await confirmIdentity(password: password)
            return true
        }
        guard let token = try await askGoogle() else { return false }
        try await confirmIdentity(googleIdToken: token)
        return true
    }

    private func askGoogle() async throws -> String? {
        guard let googleClientId, let answer = try await GoogleSignIn().ask(clientId: googleClientId) else { return nil }
        return try await googleIdToken(code: answer.code, verifier: answer.verifier, redirect: answer.redirect)
    }
}

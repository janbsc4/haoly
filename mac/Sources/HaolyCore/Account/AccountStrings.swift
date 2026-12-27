/// The web app's words for signing in and for the account.
public struct AccountStrings: Decodable, Sendable {
    public let title, body, signInButton, signOut: String
    public let resetDone, resetFailed, signedOut, deleted: String
    public let sync: Sync
    public let signIn: SignIn
    public let verification: Verification
    public let settings: Settings
    let errors: [String: String]

    public func message(_ error: any Error) -> String {
        let key = switch error as? AccountError {
        case .wrongCredentials: "wrongCredentials"
        case .weakPassword: "weakPassword"
        case .invalidEmail: "invalidEmail"
        case .tooManyAttempts: "tooManyAttempts"
        case .offline: "offline"
        case .couldNotCreate: "couldNotCreate"
        case .credentialInUse: "credentialInUse"
        case .needsRecentSignIn, .signedOut, .generic, .deletionIncomplete, nil: "generic"
        }
        return errors[key] ?? key
    }

    public struct Sync: Decodable, Sendable {
        public let syncing, synced, offline, error, local, retry: String

        public subscript(status: SyncEngine.Status) -> String {
            switch status {
            case .syncing: syncing
            case .synced: synced
            case .offline: offline
            case .failed: error
            }
        }
    }

    public struct SignIn: Decodable, Sendable {
        public struct Modes: Decodable, Sendable { public let signIn, create, reset: Mode }
        public struct Mode: Decodable, Sendable { public let title, submit, pending: String }
        public struct Privacy: Decodable, Sendable { public let before, link, after: String }
        public struct Guest: Decodable, Sendable {
            public let joins, nothingHere, question, join, joinDetail, discard, discardDetail: String
        }
        public struct Created: Decodable, Sendable { public let title, body, verifyBody, done: String }

        public let googleReady, notNow, or, email, password, newPassword, passwordHint: String
        public let modes: Modes
        public let forgotPassword, createAccount, haveAccount, backToSignIn, resetIntro, resetSent: String
        public let guest: Guest
        public let privacy: Privacy
        public let created: Created
    }

    public struct Verification: Decodable, Sendable { public let resend, sent: String }

    public struct Settings: Decodable, Sendable {
        public struct Password: Decodable, Sendable { public let heading, current, next, submit, done: String }
        public struct AddPassword: Decodable, Sendable { public let heading, body, submit, done: String }
        public struct Google: Decodable, Sendable { public let heading, connected, body, connect, done: String }
        public struct Reauth: Decodable, Sendable {
            public let title, passwordBody, googleBody, password, confirm, google, cancel: String
        }
        public struct Delete: Decodable, Sendable {
            public let heading, body, button, confirmTitle, confirmBody, confirm, working, keep, failed, incomplete: String
        }

        public let title, emailHeading, verified, unverified, privacy: String
        public let password: Password
        public let addPassword: AddPassword
        public let google: Google
        public let reauth: Reauth
        public let delete: Delete
    }
}

import Foundation
import Observation

/// Whoever holds the study state that is being synced.
@MainActor public protocol StudyOwner: AnyObject {
    var state: LearnerState { get }
    func replaceState(_ state: LearnerState)
}

/// Keeps a signed-in learner's study state and their other devices' in step.
@MainActor @Observable public final class SyncEngine {
    public enum Status: Sendable {
        case syncing, synced, offline, failed
    }

    /// What to do in one go.
    public enum Pass: Int, Sendable {
        /// Only sends what changed here, which reads nothing and so costs least.
        case send
        /// Also reads what other devices changed.
        case exchange
    }

    public private(set) var status = Status.syncing
    /// The session has ended elsewhere, for example because the account was deleted.
    @ObservationIgnored public var onSignedOut: (() -> Void)?
    @ObservationIgnored private let cloud: CloudStudy
    @ObservationIgnored private let account: AccountClient
    @ObservationIgnored private let cards: [String: Card]
    @ObservationIgnored private weak var owner: (any StudyOwner)?
    @ObservationIgnored private var running: Task<Void, Never>?
    @ObservationIgnored private var waiting: Pass?

    public init(
        backend: Backend, transport: Transport = .live, account: AccountClient, uid: String, cards: [Card],
        owner: any StudyOwner
    ) {
        cloud = CloudStudy(backend: backend, transport: transport, uid: uid) { try await account.idToken() }
        self.account = account
        self.cards = Dictionary(uniqueKeysWithValues: cards.map { ($0.id, $0) })
        self.owner = owner
    }

    /// Right after signing in: the account's state, joined by the guest's. With `fresh`, a guest
    /// with nothing studied, that one joins instead when the account has something of its own.
    /// Nothing here changes if it fails.
    func join(guest: LearnerState, orOnly fresh: LearnerState? = nil) async throws -> LearnerState {
        let changes = try await cloud.changes(since: 0)
        if let fresh {
            let account = LearnerState(account: changes, joinedBy: fresh, cards: cards)
            if account.hasStudied { return account }
        }
        return LearnerState(account: changes, joinedBy: guest, cards: cards)
    }

    /// Calls that come while one runs share a single extra run.
    public func sync(_ pass: Pass = .exchange) async {
        waiting = max(waiting?.rawValue ?? 0, pass.rawValue) == Pass.exchange.rawValue ? .exchange : .send
        if let running { return await running.value }
        let task = Task {
            while let pass = waiting {
                waiting = nil
                await run(pass)
                if status != .synced { waiting = nil }
            }
            running = nil
        }
        running = task
        await task.value
    }

    private func run(_ pass: Pass) async {
        if status != .syncing { status = .syncing }
        for attempt in 1...3 {
            do {
                try await attempt == 1 && pass == .send ? send() : exchange()
                status = .synced
                return
            } catch CloudError.offline, AccountError.offline {
                status = .offline
                return
            } catch AccountError.signedOut {
                status = .failed
                onSignedOut?()
                return
            } catch {
                // Another device got in between, or this one missed something: read it all again.
                guard attempt < 3, let owner else { break }
                var state = owner.state
                state.cursor = 0
                owner.replaceState(state)
            }
        }
        status = .failed
    }

    private func exchange() async throws {
        guard let cursor = owner?.state.cursor else { return }
        let changes = try await cloud.changes(since: cursor)
        update { $0.merge(changes, cards: cards) }
        if let state = owner?.state, state.unsynced.packs {
            try await cloud.write(state.packs, version: changes.packsVersion)
            update { $0.markSynced(packs: state.packs) }
        }
        try await send()
    }

    /// The rules refuse what is older than the server's or from before a reset, and
    /// then an exchange sorts it out.
    private func send() async throws {
        guard let state = owner?.state, !state.isSynced else { return }
        // Packs are merged with what the server has.
        if state.unsynced.packs { return try await exchange() }
        let (progress, favorites, days) = (state.unsyncedProgress, state.unsyncedFavorites, state.unsyncedDays)
        if !progress.isEmpty || !favorites.isEmpty || !days.isEmpty {
            try await cloud.write(progress: progress, favorites: favorites, studyDays: days)
            update { $0.markSynced(progress: progress, favorites: favorites, studyDays: days) }
        }
    }

    private func update(_ change: (inout LearnerState) -> Void) {
        guard let owner else { return }
        var state = owner.state
        change(&state)
        if state != owner.state { owner.replaceState(state) }
    }

    /// Starts over on every device. Needs a connection, so that nothing comes back later.
    public func startOver(firstPackId: String) async throws {
        await running?.value
        owner?.replaceState(LearnerState(startedOver: try await cloud.reset(firstPackId: firstPackId)))
    }

    /// Firebase refuses to delete a sign-in older than about five minutes, so this asks
    /// for a new one before anything is gone.
    public func deleteAccount(remindersURL: URL?, transport: Transport = .live) async throws {
        guard try await account.lastSignIn() > .now - 4 * 60 else { throw AccountError.needsRecentSignIn }
        if let remindersURL {
            let answer = try await transport.send(
                .plain(remindersURL.appending(path: "account"), method: "DELETE", token: account.idToken())
            )
            guard answer.isSuccess else { throw CloudError.refused(status: answer.status) }
        }
        await running?.value
        try await cloud.deleteEverything()
        do {
            try await account.deleteSignIn()
        } catch {
            throw AccountError.deletionIncomplete
        }
    }
}

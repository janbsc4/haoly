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

    public private(set) var status = Status.syncing
    /// The session has ended elsewhere, for example because the account was deleted.
    @ObservationIgnored public var onSignedOut: (() -> Void)?
    @ObservationIgnored private let cloud: CloudStudy
    @ObservationIgnored private let account: AccountClient
    @ObservationIgnored private let cards: [String: Card]
    @ObservationIgnored private weak var owner: (any StudyOwner)?
    @ObservationIgnored private var running: Task<Void, Never>?
    @ObservationIgnored private var needsAnotherRun = false

    public init(
        backend: Backend, transport: Transport = .live, account: AccountClient, uid: String, cards: [Card],
        owner: any StudyOwner
    ) {
        cloud = CloudStudy(backend: backend, transport: transport, uid: uid) { try await account.idToken() }
        self.account = account
        self.cards = Dictionary(uniqueKeysWithValues: cards.map { ($0.id, $0) })
        self.owner = owner
    }

    /// Right after signing in: the account's state, joined by the guest's. Nothing
    /// here changes if it fails.
    public func join(guest: LearnerState) async throws -> LearnerState {
        LearnerState(account: try await cloud.changes(since: 0), joinedBy: guest, cards: cards)
    }

    /// Reads what other devices changed, then sends what changed here. Calls that
    /// come while one runs share a single extra run.
    public func sync() async {
        if let running {
            needsAnotherRun = true
            return await running.value
        }
        let task = Task {
            repeat {
                needsAnotherRun = false
                await run()
            } while needsAnotherRun && status == .synced
        }
        running = task
        await task.value
        running = nil
    }

    private func run() async {
        if status != .syncing { status = .syncing }
        for attempt in 1...3 {
            do {
                try await exchange()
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

        guard let state = owner?.state, !state.isSynced else { return }
        if state.unsynced.packs {
            try await cloud.write(state.packs, version: changes.packsVersion)
            update { $0.markSynced(packs: state.packs) }
        }
        let (progress, favorites) = (state.unsyncedProgress, state.unsyncedFavorites)
        if !progress.isEmpty || !favorites.isEmpty {
            try await cloud.write(progress: progress, favorites: favorites)
            update { $0.markSynced(progress: progress, favorites: favorites) }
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
        try await account.deleteSignIn()
    }
}

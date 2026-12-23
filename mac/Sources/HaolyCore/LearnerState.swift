import Foundation

/// A guest's study state, saved on this Mac.
public struct LearnerState: Codable, Equatable, Sendable {
    public private(set) var schemaVersion = 1
    public private(set) var progress: ProgressMap = [:]
    public private(set) var favorites: FavoriteMap = [:]
    public private(set) var openPackIds: [String]
    public private(set) var packsUpdatedAt = 0
    /// Study state older than this must not come back after a reset.
    public private(set) var resetAt = 0

    public init(firstPackId: String) {
        openPackIds = [firstPackId]
    }

    public func isFavorite(_ card: Card) -> Bool {
        favorites[card.id]?.favorite ?? false
    }

    /// Forgets everything studied. Entries older than `resetAt` must not come back.
    public mutating func reset(firstPackId: String, now: Int) {
        let resetAt = max(now, self.resetAt + 1)
        self = LearnerState(firstPackId: firstPackId)
        self.resetAt = resetAt
        packsUpdatedAt = resetAt
    }

    mutating func record(_ unit: StudyUnit, status: ProgressStatus, outcome: RecallOutcome?, now: Int) {
        let previous = progress[unit.key]
        let stage = StudyRules.nextReviewStage(previous, status: status, now: now)
        let (lapses, streak) = StudyRules.nextRecallStats(previous, outcome: outcome)
        // Zero counts are left out, as on the web: the database rules refuse them.
        progress[unit.key] = ProgressEntry(
            cardId: unit.card.id,
            direction: unit.direction,
            status: status,
            clientUpdatedAt: StudyRules.nextClientTimestamp(previous?.clientUpdatedAt, now: now),
            serverUpdatedAt: nil,
            resetAt: resetAt,
            schemaVersion: 2,
            reviewStage: stage > 0 ? stage : nil,
            lapses: lapses > 0 ? lapses : nil,
            streak: streak > 0 ? streak : nil
        )
    }

    public mutating func toggleFavorite(_ card: Card, now: Int) {
        favorites[card.id] = FavoriteEntry(
            cardId: card.id,
            favorite: !isFavorite(card),
            clientUpdatedAt: StudyRules.nextClientTimestamp(favorites[card.id]?.clientUpdatedAt, now: now),
            serverUpdatedAt: nil,
            resetAt: resetAt,
            schemaVersion: 2
        )
    }

    public mutating func openPack(_ id: String, now: Int) {
        guard !openPackIds.contains(id) else { return }
        openPackIds = (openPackIds + [id]).sorted()
        packsUpdatedAt = StudyRules.nextClientTimestamp(packsUpdatedAt, now: now)
    }
}

/// Reads and writes the learner state file. Saving never waits for the disk.
public final class LearnerStore: Sendable {
    private let file: URL
    private let queue = DispatchQueue(label: "app.haoly.mac.store", qos: .utility)
    private let onFailure: @Sendable () -> Void

    public init(directory: URL, onFailure: @escaping @Sendable () -> Void) {
        file = directory.appending(path: "guest-state.json")
        self.onFailure = onFailure
    }

    /// Nil on a first launch. An unreadable file is moved aside, never overwritten.
    public func load() -> LearnerState? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        if let state = try? JSONDecoder().decode(LearnerState.self, from: data), !state.openPackIds.isEmpty {
            return state
        }
        let stamp = Int(Date.now.timeIntervalSince1970)
        try? FileManager.default.moveItem(
            at: file, to: file.deletingLastPathComponent().appending(path: "guest-state.unreadable-\(stamp).json")
        )
        return nil
    }

    public func save(_ state: LearnerState) {
        queue.async { [file, onFailure] in
            do {
                try FileManager.default.createDirectory(
                    at: file.deletingLastPathComponent(), withIntermediateDirectories: true
                )
                try JSONEncoder().encode(state).write(to: file, options: .atomic)
            } catch {
                onFailure()
            }
        }
    }

    /// Waits for pending saves, before the app quits.
    public func flush() {
        queue.sync {}
    }
}

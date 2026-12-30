import Foundation

/// What a guest or an account has studied, saved on this Mac.
public struct LearnerState: Codable, Equatable, Sendable {
    public private(set) var schemaVersion = 1
    public private(set) var progress: ProgressMap = [:]
    public private(set) var favorites: FavoriteMap = [:]
    public private(set) var openPackIds: [String]
    public private(set) var packsUpdatedAt = 0
    /// What the stats screen shows of the past.
    public private(set) var studyDays: StudyDayMap = [:]
    /// Signs this device's days. New after starting over or changing accounts, so that a day
    /// starting again from zero never overwrites what was already sent.
    private(set) var source = StudyDays.newSource()
    /// Study state older than this must not come back after a reset.
    public private(set) var resetAt = 0
    /// What the account's other devices do not have yet. A guest's is never read.
    private(set) var unsynced = Unsynced()
    /// The newest server time this device has read up to; 0 reads everything.
    var cursor = 0

    struct Unsynced: Codable, Equatable, Sendable {
        var progress: Set<String> = []
        var favorites: Set<String> = []
        var packs = false
        var days: Set<String> = []
        var isEmpty: Bool { progress.isEmpty && favorites.isEmpty && !packs && days.isEmpty }
    }

    public init(firstPackId: String) {
        openPackIds = [firstPackId]
    }

    /// Files from before there were accounts, or days, lack the later ones.
    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = try container.decode(Int.self, forKey: .schemaVersion)
        progress = try container.decode(ProgressMap.self, forKey: .progress)
        favorites = try container.decode(FavoriteMap.self, forKey: .favorites)
        openPackIds = try container.decode([String].self, forKey: .openPackIds)
        packsUpdatedAt = try container.decode(Int.self, forKey: .packsUpdatedAt)
        resetAt = try container.decode(Int.self, forKey: .resetAt)
        unsynced = try container.decodeIfPresent(Unsynced.self, forKey: .unsynced) ?? Unsynced()
        if let days = try container.decodeIfPresent(StudyDayMap.self, forKey: .studyDays) {
            studyDays = days
            source = try container.decode(String.self, forKey: .source)
            cursor = try container.decodeIfPresent(Int.self, forKey: .cursor) ?? 0
        }
        // Otherwise the cursor stays 0: other devices may have recorded days before this one could read them.
    }

    public func isFavorite(_ card: Card) -> Bool {
        favorites[card.id]?.favorite ?? false
    }

    /// Whether there is anything to lose.
    public var hasStudied: Bool { !progress.isEmpty || favorites.values.contains(where: \.favorite) }

    /// Forgets everything studied. Entries older than `resetAt` must not come back.
    public mutating func reset(firstPackId: String, now: Int) {
        let resetAt = max(now, self.resetAt + 1)
        self = LearnerState(firstPackId: firstPackId)
        self.resetAt = resetAt
        packsUpdatedAt = resetAt
    }

    mutating func record(_ unit: StudyUnit, status: ProgressStatus, outcome: RecallOutcome?, now: Int) {
        let before = progress
        let previous = before[unit.key]
        let stage = StudyRules.nextReviewStage(previous, status: status, now: now)
        let (lapses, streak) = StudyRules.nextRecallStats(previous, outcome: outcome)
        let today = StudyDays.localDay(now)
        // The rules refuse as many as mastery takes, which midnight could bring about here.
        let recallDays = status == .learning
            ? StudyRules.nextRecallDays(previous, outcome: outcome, today: today).suffix(StudyRules.masteryDays - 1)
            : []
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
            streak: streak > 0 ? streak : nil,
            recallDays: recallDays.isEmpty ? nil : Array(recallDays)
        )
        unsynced.progress.insert(unit.key)

        let changed = StudyDays.recordAnswer(
            studyDays, before: before, after: progress, outcome: outcome, source: source,
            today: today, now: now, resetAt: resetAt
        )
        for (key, day) in changed {
            studyDays[key] = day
            unsynced.days.insert(key)
        }
    }

    /// What is saved about one unit, kept to take a later answer back.
    public struct SavedAnswer: Sendable {
        public let unitKey: String
        fileprivate let entry: ProgressEntry?
        fileprivate let isUnsynced: Bool
        fileprivate let studyDays: StudyDayMap
    }

    public func savedAnswer(_ unitKey: String) -> SavedAnswer {
        SavedAnswer(
            unitKey: unitKey, entry: progress[unitKey], isUnsynced: unsynced.progress.contains(unitKey),
            studyDays: studyDays
        )
    }

    /// Puts back exactly what was saved, dates included, so a review that was due is due again.
    ///
    /// An answer that already reached the account stays there until the card is answered
    /// again. That comes next, because undoing shows the card; the older answer is not
    /// sent, since the database refuses anything older than what it has.
    public mutating func restore(_ saved: SavedAnswer) {
        progress[saved.unitKey] = saved.entry
        if saved.isUnsynced {
            unsynced.progress.insert(saved.unitKey)
        } else {
            unsynced.progress.remove(saved.unitKey)
        }
        restoreDay(saved.studyDays)
    }

    /// The answer no longer counts in its day. A day's record is newer each time it changes,
    /// also when its counts go down, because the database refuses anything older.
    private mutating func restoreDay(_ saved: StudyDayMap) {
        let totals = StudyDays.totals(progress)
        for (key, day) in studyDays where day.source == source && day.answered != saved[key]?.answered ?? 0 {
            studyDays[key] = StudyDay(
                day: day.day, source: source, answered: saved[key]?.answered ?? 0, missed: saved[key]?.missed ?? 0,
                recalled: saved[key]?.recalled ?? 0, mastered: totals.mastered, learning: totals.learning,
                clientUpdatedAt: day.clientUpdatedAt + 1, serverUpdatedAt: nil, resetAt: resetAt, schemaVersion: 2
            )
            unsynced.days.insert(key)
        }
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
        unsynced.favorites.insert(card.id)
    }

    public mutating func openPack(_ id: String, now: Int) {
        guard !openPackIds.contains(id) else { return }
        openPackIds = (openPackIds + [id]).sorted()
        packsUpdatedAt = StudyRules.nextClientTimestamp(packsUpdatedAt, now: now)
        unsynced.packs = true
    }
}

// MARK: - Accounts

extension LearnerState {
    public var isSynced: Bool { unsynced.isEmpty }

    /// An account's state from the cloud, joined by what a guest studied on this Mac.
    init(account cloud: CloudChanges, joinedBy guest: LearnerState, cards: [String: Card]) {
        openPackIds = []
        resetAt = cloud.packs?.resetAt ?? 0
        merge(cloud, cards: cards)

        for entry in guest.progress.values where entry.clientUpdatedAt > resetAt {
            let key = entry.key
            guard entry.clientUpdatedAt > progress[key]?.clientUpdatedAt ?? 0 else { continue }
            progress[key] = entry.moved(to: resetAt)
            unsynced.progress.insert(key)
        }
        for (id, entry) in guest.favorites where entry.clientUpdatedAt > resetAt {
            guard entry.clientUpdatedAt > favorites[id]?.clientUpdatedAt ?? 0 else { continue }
            favorites[id] = entry.moved(to: resetAt)
            unsynced.favorites.insert(id)
        }
        source = guest.source
        for (key, day) in guest.studyDays where day.clientUpdatedAt >= resetAt {
            guard day.clientUpdatedAt > studyDays[key]?.clientUpdatedAt ?? -1 else { continue }
            studyDays[key] = day.moved(to: resetAt)
            unsynced.days.insert(key)
        }
        open(guest.openPackIds, updatedAt: guest.packsUpdatedAt)
    }

    /// A fresh account, right after starting over.
    init(startedOver packs: CloudPacks) {
        openPackIds = packs.openPackIds
        packsUpdatedAt = packs.clientUpdatedAt
        resetAt = packs.resetAt
        cursor = packs.resetAt
    }

    /// Takes in what other devices changed. The newer of two answers wins, and what
    /// is newer here stays marked for sending.
    mutating func merge(_ cloud: CloudChanges, cards: [String: Card]) {
        if let packs = cloud.packs {
            if packs.resetAt > resetAt { startOver(packs) }
            let merged = Set(openPackIds).union(packs.openPackIds)
            unsynced.packs = merged != Set(packs.openPackIds)
            openPackIds = merged.sorted()
            packsUpdatedAt = max(packsUpdatedAt, packs.clientUpdatedAt)
        } else {
            // An account from before there were packs: open those it has studied.
            let studied = cloud.progress.map(\.cardId) + cloud.favorites.filter(\.favorite).map(\.cardId)
            open(studied.compactMap { cards[$0]?.packId }, updatedAt: 0)
            unsynced.packs = true
        }

        for entry in cloud.progress where entry.resetAt ?? 0 == resetAt {
            let entry = entry.canonical(for: cards[entry.cardId])
            let key = entry.key
            if let own = progress[key], own.clientUpdatedAt > entry.clientUpdatedAt {
                unsynced.progress.insert(key)
            } else {
                progress[key] = entry
                unsynced.progress.remove(key)
            }
        }
        for entry in cloud.favorites where entry.resetAt ?? 0 == resetAt {
            if let own = favorites[entry.cardId], own.clientUpdatedAt > entry.clientUpdatedAt {
                unsynced.favorites.insert(entry.cardId)
            } else {
                favorites[entry.cardId] = entry
                unsynced.favorites.remove(entry.cardId)
            }
        }
        for day in cloud.studyDays where day.resetAt == resetAt {
            if let own = studyDays[day.key], own.clientUpdatedAt > day.clientUpdatedAt {
                unsynced.days.insert(day.key)
            } else {
                studyDays[day.key] = day
                unsynced.days.remove(day.key)
            }
        }
        cursor = max(cursor, cloud.cursor)
    }

    private mutating func open(_ packIds: [String], updatedAt: Int) {
        let merged = Set(openPackIds).union(packIds)
        guard merged != Set(openPackIds) else { return }
        openPackIds = merged.sorted()
        packsUpdatedAt = max(packsUpdatedAt, updatedAt)
        unsynced.packs = true
    }

    /// Another device started over. Only what was studied here since then stays.
    private mutating func startOver(_ packs: CloudPacks) {
        resetAt = packs.resetAt
        progress = progress.filter { $1.clientUpdatedAt > packs.resetAt }.mapValues { $0.moved(to: packs.resetAt) }
        favorites = favorites.filter { $1.clientUpdatedAt > packs.resetAt }.mapValues { $0.moved(to: packs.resetAt) }
        // A day's counts cannot be split at the moment of starting over.
        studyDays = [:]
        openPackIds = packs.openPackIds
        packsUpdatedAt = packs.clientUpdatedAt
        unsynced = Unsynced(progress: Set(progress.keys), favorites: Set(favorites.keys))
    }

    var packs: CloudPacks { CloudPacks(openPackIds: openPackIds, clientUpdatedAt: packsUpdatedAt, resetAt: resetAt) }
    var unsyncedProgress: [ProgressEntry] { unsynced.progress.compactMap { progress[$0]?.moved(to: resetAt) } }
    var unsyncedFavorites: [FavoriteEntry] { unsynced.favorites.compactMap { favorites[$0]?.moved(to: resetAt) } }
    var unsyncedDays: [StudyDay] { unsynced.days.compactMap { studyDays[$0]?.moved(to: resetAt) } }

    /// The server has these now. Anything answered again in the meantime stays unsynced.
    mutating func markSynced(
        progress sent: [ProgressEntry], favorites sentFavorites: [FavoriteEntry], studyDays sentDays: [StudyDay]
    ) {
        for entry in sent where progress[entry.key]?.clientUpdatedAt == entry.clientUpdatedAt {
            unsynced.progress.remove(entry.key)
        }
        for entry in sentFavorites where favorites[entry.cardId]?.clientUpdatedAt == entry.clientUpdatedAt {
            unsynced.favorites.remove(entry.cardId)
        }
        for day in sentDays where studyDays[day.key]?.clientUpdatedAt == day.clientUpdatedAt {
            unsynced.days.remove(day.key)
        }
    }

    mutating func markSynced(packs sent: CloudPacks) {
        if packs == sent { unsynced.packs = false }
    }
}

extension ProgressEntry {
    var key: String { "\(cardId)::\(direction.rawValue)" }

    fileprivate func moved(to resetAt: Int) -> ProgressEntry {
        ProgressEntry(
            cardId: cardId, direction: direction, status: status, clientUpdatedAt: clientUpdatedAt,
            serverUpdatedAt: serverUpdatedAt, resetAt: resetAt, schemaVersion: 2, reviewStage: reviewStage,
            lapses: lapses, streak: streak, recallDays: recallDays
        )
    }

    /// Concept cards once had the two directions of a word.
    fileprivate func canonical(for card: Card?) -> ProgressEntry {
        guard card?.kind == .concept, direction != .concept else { return self }
        return ProgressEntry(
            cardId: cardId, direction: .concept, status: status, clientUpdatedAt: clientUpdatedAt,
            serverUpdatedAt: serverUpdatedAt, resetAt: resetAt, schemaVersion: 2, reviewStage: reviewStage,
            lapses: lapses, streak: streak, recallDays: recallDays
        )
    }
}

extension FavoriteEntry {
    fileprivate func moved(to resetAt: Int) -> FavoriteEntry {
        FavoriteEntry(
            cardId: cardId, favorite: favorite, clientUpdatedAt: clientUpdatedAt, serverUpdatedAt: serverUpdatedAt,
            resetAt: resetAt, schemaVersion: 2
        )
    }
}

extension StudyDay {
    fileprivate func moved(to resetAt: Int) -> StudyDay {
        StudyDay(
            day: day, source: source, answered: answered, missed: missed, recalled: recalled, mastered: mastered,
            learning: learning, clientUpdatedAt: clientUpdatedAt, serverUpdatedAt: serverUpdatedAt,
            resetAt: resetAt, schemaVersion: 2
        )
    }
}

extension LearnerState.Unsynced {
    /// Files from before there were days lack those.
    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        progress = try container.decode(Set<String>.self, forKey: .progress)
        favorites = try container.decode(Set<String>.self, forKey: .favorites)
        packs = try container.decode(Bool.self, forKey: .packs)
        days = try container.decodeIfPresent(Set<String>.self, forKey: .days) ?? []
    }
}

/// Reads and writes a learner state file, one for the guest and one per account.
/// Saving never waits for the disk.
public final class LearnerStore: Sendable {
    private let file: URL
    private let queue = DispatchQueue(label: "app.haoly.mac.store", qos: .utility)
    private let onFailure: @Sendable () -> Void

    /// `uid` is nil for the guest.
    public init(directory: URL, uid: String? = nil, onFailure: @escaping @Sendable () -> Void) {
        file = directory.appending(path: uid.map { "account-\($0).json" } ?? "guest-state.json")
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
            at: file, to: file.deletingPathExtension().appendingPathExtension("unreadable-\(stamp).json")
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

    /// Leaves nothing behind, after signing out or once an account has taken over.
    public func delete() {
        queue.async { [file] in try? FileManager.default.removeItem(at: file) }
    }

    /// Waits for pending saves, before the app quits.
    public func flush() {
        queue.sync {}
    }
}

import Foundation

#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The open packs as Firestore holds them. `resetAt` separates what was studied
/// before the learner last started over, which must not come back.
struct CloudPacks: Equatable, Sendable {
    var openPackIds: [String]
    var clientUpdatedAt: Int
    var resetAt: Int
}

/// What changed in the cloud since `cursor`.
struct CloudChanges: Sendable {
    var packs: CloudPacks?
    /// Names this version of the packs, so that a write can insist it is still the latest.
    var packsVersion: String?
    var progress: [ProgressEntry] = []
    var favorites: [FavoriteEntry] = []
    var studyDays: [StudyDay] = []
    var cursor: Int
}

public enum CloudError: Error {
    /// Another device wrote first: read again, then try again.
    case conflict
    case refused(status: Int)
    case offline
}

/// The learner's study state in Firestore, over its REST interface. Documents have
/// the shape `src/lib/firebaseClient.ts` writes and `firestore.rules` accepts.
struct CloudStudy: Sendable {
    let backend: Backend
    let transport: Transport
    let uid: String
    let token: @Sendable () async throws -> String

    private static let batchLimit = 500

    // MARK: Reading

    /// Everything when `cursor` is 0, later only what changed: each document read counts.
    func changes(since cursor: Int) async throws -> CloudChanges {
        async let packs = document("state/cardPacks")
        async let progress = documents("progress", since: cursor)
        async let favorites = documents("favorites", since: cursor)
        async let studyDays = documents("studyDays", since: cursor)
        let (packsDocument, progressDocuments, favoriteDocuments) = try await (packs, progress, favorites)
        let dayDocuments = try await studyDays
        let times = (progressDocuments + favoriteDocuments + dayDocuments).compactMap { $0.fields["serverUpdatedAt"]?.milliseconds }
        return CloudChanges(
            packs: packsDocument.flatMap(Self.packs),
            packsVersion: packsDocument?.updateTime,
            progress: progressDocuments.compactMap(Self.progress),
            favorites: favoriteDocuments.compactMap(Self.favorite),
            studyDays: dayDocuments.compactMap(Self.studyDay),
            cursor: max(cursor, times.max() ?? 0)
        )
    }

    private func document(_ path: String) async throws -> Document? {
        let answer = try await send(.plain(url(path), token: token()))
        if answer.status == 404 { return nil }
        return try decode(answer)
    }

    private func documents(_ collection: String, since cursor: Int) async throws -> [Document] {
        struct Query: Encodable {
            let structuredQuery: Structured
            struct Structured: Encodable {
                let from: [[String: String]]
                let `where`: Where?
            }
            struct Where: Encodable { let fieldFilter: Filter }
            struct Filter: Encodable {
                let field: [String: String]
                let op: String
                let value: Value
            }
        }
        struct Row: Decodable { let document: Document? }
        // Reads the last seconds again: a write can become visible just after a later one.
        let filter = Query.Filter(
            field: ["fieldPath": "serverUpdatedAt"], op: "GREATER_THAN_OR_EQUAL",
            value: .timestamp(milliseconds: cursor - 10_000)
        )
        let query = Query(structuredQuery: .init(
            from: [["collectionId": collection]], where: cursor == 0 ? nil : .init(fieldFilter: filter)
        ))
        let answer = try await send(.json(url("", action: "runQuery"), token: token(), body: query))
        return try (decode(answer) as [Row]).compactMap(\.document)
    }

    // MARK: Writing

    /// Fails with `conflict` when the packs changed since `version` was read.
    func write(_ packs: CloudPacks, version: String?) async throws {
        try await commit([Write(
            update: Document(name: name("state/cardPacks"), fields: [
                "openPackIds": .array(Array(Set(packs.openPackIds)).sorted().map(Value.string)),
                "clientUpdatedAt": .timestamp(milliseconds: packs.clientUpdatedAt),
                "resetAt": .timestamp(milliseconds: packs.resetAt),
                "schemaVersion": .integer(1),
            ]),
            serverTimes: ["serverUpdatedAt"],
            precondition: version.map { .init(updateTime: $0, exists: nil) } ?? .init(updateTime: nil, exists: false)
        )])
    }

    func write(progress: [ProgressEntry], favorites: [FavoriteEntry], studyDays: [StudyDay]) async throws {
        let answers = progress.map { entry in
            var fields = Self.fields(entry.cardId, entry.clientUpdatedAt, entry.resetAt)
            fields["direction"] = .string(entry.direction.rawValue)
            fields["status"] = .string(entry.status.rawValue)
            for (name, count) in [("lapses", entry.lapses), ("streak", entry.streak), ("reviewStage", entry.reviewStage)] {
                // The rules refuse a count of zero, and a review stage on a card that is not mastered.
                if let count, count > 0, name != "reviewStage" || entry.status == .known { fields[name] = .integer(count) }
            }
            if entry.status == .learning, let days = entry.recallDays, !days.isEmpty {
                fields["recallDays"] = .array(days.map { .string($0) })
            }
            return Write(
                update: Document(name: name("progress/\(entry.cardId)_\(entry.direction.rawValue)"), fields: fields),
                serverTimes: ["serverUpdatedAt"]
            )
        }
        let stars = favorites.map { entry in
            var fields = Self.fields(entry.cardId, entry.clientUpdatedAt, entry.resetAt)
            fields["favorite"] = .boolean(entry.favorite)
            return Write(
                update: Document(name: name("favorites/\(entry.cardId)"), fields: fields), serverTimes: ["serverUpdatedAt"]
            )
        }
        let days = studyDays.map { day in
            Write(
                update: Document(name: name("studyDays/\(day.key)"), fields: [
                    "day": .string(day.day),
                    "source": .string(day.source),
                    "answered": .integer(day.answered),
                    "missed": .integer(day.missed),
                    "recalled": .integer(day.recalled),
                    "mastered": .integer(day.mastered),
                    "learning": .integer(day.learning),
                    "clientUpdatedAt": .timestamp(milliseconds: day.clientUpdatedAt),
                    "resetAt": .timestamp(milliseconds: day.resetAt),
                    "schemaVersion": .integer(2),
                ]),
                serverTimes: ["serverUpdatedAt"]
            )
        }
        try await commitInBatches(answers + stars + days)
    }

    private static func fields(_ cardId: String, _ clientUpdatedAt: Int, _ resetAt: Int?) -> [String: Value] {
        [
            "cardId": .string(cardId),
            "clientUpdatedAt": .timestamp(milliseconds: clientUpdatedAt),
            "resetAt": .timestamp(milliseconds: resetAt ?? 0),
            "schemaVersion": .integer(2),
        ]
    }

    /// Starts over on every device: the server sets the new boundary, then the old entries go.
    func reset(firstPackId: String) async throws -> CloudPacks {
        try await commit([Write(
            update: Document(name: name("state/cardPacks"), fields: [
                "openPackIds": .array([.string(firstPackId)]), "schemaVersion": .integer(1),
            ]),
            serverTimes: ["clientUpdatedAt", "serverUpdatedAt", "resetAt"]
        )])
        guard let packs = try await document("state/cardPacks").flatMap(Self.packs) else {
            throw CloudError.refused(status: 0)
        }
        try await deleteEntries()
        return packs
    }

    /// Removes every study document. The marker locks out devices that still hold a token,
    /// and the rules only let the packs go together with it.
    func deleteEverything() async throws {
        try await commit([
            Write(update: Document(name: name("state/deletion"), fields: [:]), serverTimes: ["deletedAt"]),
            Write(delete: name("state/cardPacks")),
        ])
        try await deleteEntries()
    }

    private func deleteEntries() async throws {
        async let progress = documents("progress", since: 0)
        async let favorites = documents("favorites", since: 0)
        async let studyDays = documents("studyDays", since: 0)
        try await commitInBatches((progress + favorites + studyDays).map { Write(delete: $0.name) })
    }

    private func commitInBatches(_ writes: [Write]) async throws {
        for start in stride(from: 0, to: writes.count, by: Self.batchLimit) {
            try await commit(Array(writes[start..<min(start + Self.batchLimit, writes.count)]))
        }
    }

    private func commit(_ writes: [Write]) async throws {
        let answer = try await send(.json(
            backend.firestore.deletingLastPathComponent().appending(path: "documents:commit"), token: token(),
            body: ["writes": writes]
        ))
        guard !answer.isSuccess else { return }
        struct Failure: Decodable {
            struct Details: Decodable { let status: String }
            let error: Details
        }
        let status = (try? JSONDecoder().decode(Failure.self, from: answer.body))?.error.status ?? ""
        throw ["ABORTED", "FAILED_PRECONDITION", "ALREADY_EXISTS", "NOT_FOUND"].contains(status)
            ? CloudError.conflict : CloudError.refused(status: answer.status)
    }

    // MARK: Requests

    private func url(_ path: String, action: String? = nil) -> URL {
        let user = backend.firestore.appending(path: "users/\(uid)")
        if let action { return user.deletingLastPathComponent().appending(path: "\(uid):\(action)") }
        return user.appending(path: path)
    }

    private func name(_ path: String) -> String {
        "projects/\(backend.projectId)/databases/(default)/documents/users/\(uid)/\(path)"
    }

    private func send(_ request: URLRequest) async throws -> Answer {
        do {
            return try await transport.send(request)
        } catch {
            throw CloudError.offline
        }
    }

    private func decode<Body: Decodable>(_ answer: Answer) throws -> Body {
        guard answer.isSuccess else { throw CloudError.refused(status: answer.status) }
        return try JSONDecoder().decode(Body.self, from: answer.body)
    }

    // MARK: Documents

    /// Nil for anything malformed, as on the web: one bad document must not stop the rest.
    private static func progress(_ document: Document) -> ProgressEntry? {
        let fields = document.fields
        guard let cardId = fields["cardId"]?.text, let updated = fields["clientUpdatedAt"]?.milliseconds,
              let direction = fields["direction"]?.text.flatMap(Direction.init(stored:)),
              let status = fields["status"]?.text.flatMap(ProgressStatus.init) else { return nil }
        var recallDays: [String] = []
        if case .array(let days)? = fields["recallDays"] { recallDays = days.compactMap(\.text).filter(StudyDays.isDay) }
        let positive = { (name: String) in fields[name]?.number.flatMap { $0 > 0 ? $0 : nil } }
        return ProgressEntry(
            cardId: cardId, direction: direction, status: status, clientUpdatedAt: updated,
            serverUpdatedAt: fields["serverUpdatedAt"]?.milliseconds, resetAt: fields["resetAt"]?.milliseconds ?? 0,
            schemaVersion: 2, reviewStage: positive("reviewStage"), lapses: positive("lapses"), streak: positive("streak"),
            recallDays: recallDays.isEmpty ? nil : recallDays
        )
    }

    private static func favorite(_ document: Document) -> FavoriteEntry? {
        let fields = document.fields
        guard let cardId = fields["cardId"]?.text, let updated = fields["clientUpdatedAt"]?.milliseconds,
              case .boolean(let favorite)? = fields["favorite"] else { return nil }
        return FavoriteEntry(
            cardId: cardId, favorite: favorite, clientUpdatedAt: updated,
            serverUpdatedAt: fields["serverUpdatedAt"]?.milliseconds, resetAt: fields["resetAt"]?.milliseconds ?? 0,
            schemaVersion: 2
        )
    }

    private static func studyDay(_ document: Document) -> StudyDay? {
        let fields = document.fields
        let count = { (name: String) in fields[name]?.number.flatMap { $0 >= 0 ? $0 : nil } }
        guard let day = fields["day"]?.text, StudyDays.isDay(day), let source = fields["source"]?.text,
              let answered = count("answered"), let missed = count("missed"), let recalled = count("recalled"),
              let mastered = count("mastered"), let learning = count("learning"),
              let updated = fields["clientUpdatedAt"]?.milliseconds else { return nil }
        return StudyDay(
            day: day, source: source, answered: answered, missed: missed, recalled: recalled, mastered: mastered,
            learning: learning, clientUpdatedAt: updated, serverUpdatedAt: fields["serverUpdatedAt"]?.milliseconds,
            resetAt: fields["resetAt"]?.milliseconds ?? 0, schemaVersion: 2
        )
    }

    private static func packs(_ document: Document) -> CloudPacks? {
        guard case .array(let ids)? = document.fields["openPackIds"],
              let updated = document.fields["clientUpdatedAt"]?.milliseconds,
              let resetAt = document.fields["resetAt"]?.milliseconds else { return nil }
        return CloudPacks(openPackIds: ids.compactMap(\.text), clientUpdatedAt: updated, resetAt: resetAt)
    }
}

extension Direction {
    /// Also reads the two names the web app used before there was English.
    /// `LearnerState.merge` sorts out what they mean for a concept card.
    fileprivate init?(stored name: String) {
        switch name {
        case "hanzi-es": self = .hanziToMeaning
        case "es-hanzi": self = .meaningToHanzi
        default: self.init(rawValue: name)
        }
    }
}

// MARK: - Firestore's JSON

private struct Document: Codable {
    let name: String
    let fields: [String: Value]
    var updateTime: String?

    init(name: String, fields: [String: Value]) {
        self.name = name
        self.fields = fields
    }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decode(String.self, forKey: .name)
        // A document without fields leaves them out.
        fields = try container.decodeIfPresent([String: Value].self, forKey: .fields) ?? [:]
        updateTime = try container.decodeIfPresent(String.self, forKey: .updateTime)
    }
}

private struct Write: Encodable {
    struct Transform: Encodable {
        let fieldPath: String
        let setToServerValue = "REQUEST_TIME"
    }
    struct Precondition: Encodable {
        let updateTime: String?
        let exists: Bool?
    }

    let update: Document?
    let updateTransforms: [Transform]?
    let delete: String?
    let currentDocument: Precondition?

    init(update: Document, serverTimes: [String], precondition: Precondition? = nil) {
        self.update = update
        updateTransforms = serverTimes.map(Transform.init)
        delete = nil
        currentDocument = precondition
    }

    init(delete name: String) {
        update = nil
        updateTransforms = nil
        delete = name
        currentDocument = nil
    }
}

private enum Value: Codable {
    case string(String)
    case integer(Int)
    case boolean(Bool)
    case timestamp(String)
    case array([Value])
    case other

    static func timestamp(milliseconds: Int) -> Value {
        // By hand, because formatting a Date with fractions can lose a millisecond, and the
        // rules compare `resetAt` exactly.
        let seconds = Date(timeIntervalSince1970: Double(milliseconds / 1000)).formatted(.iso8601).dropLast()
        let fraction = String(1000 + milliseconds % 1000).dropFirst()
        return .timestamp("\(seconds).\(fraction)Z")
    }

    var text: String? { if case .string(let text) = self { text } else { nil } }
    var number: Int? { if case .integer(let number) = self { number } else { nil } }

    var milliseconds: Int? {
        guard case .timestamp(let text) = self else { return nil }
        // Firestore writes no fraction for whole seconds, and up to nine digits otherwise.
        let parts = text.dropLast().split(separator: ".")
        guard let seconds = parts.first, let date = try? Date("\(seconds)Z", strategy: .iso8601) else { return nil }
        let fraction = parts.count > 1 ? Int(parts[1].padding(toLength: 3, withPad: "0", startingAt: 0)) ?? 0 : 0
        return Int(date.timeIntervalSince1970) * 1000 + fraction
    }

    private enum Key: String, CodingKey {
        case stringValue, integerValue, booleanValue, timestampValue, arrayValue
    }
    private struct List: Codable { let values: [Value]? }

    init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: Key.self)
        self = switch container.allKeys.first {
        case .stringValue: .string(try container.decode(String.self, forKey: .stringValue))
        case .integerValue: .integer(Int(try container.decode(String.self, forKey: .integerValue)) ?? 0)
        case .booleanValue: .boolean(try container.decode(Bool.self, forKey: .booleanValue))
        case .timestampValue: .timestamp(try container.decode(String.self, forKey: .timestampValue))
        case .arrayValue: .array(try container.decode(List.self, forKey: .arrayValue).values ?? [])
        case nil: .other
        }
    }

    func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: Key.self)
        switch self {
        case .string(let text): try container.encode(text, forKey: .stringValue)
        case .integer(let number): try container.encode(String(number), forKey: .integerValue)
        case .boolean(let value): try container.encode(value, forKey: .booleanValue)
        case .timestamp(let text): try container.encode(text, forKey: .timestampValue)
        case .array(let values): try container.encode(List(values: values), forKey: .arrayValue)
        case .other: break
        }
    }
}

import Foundation

public enum Direction: String, Codable, Sendable {
    case hanziToMeaning = "hanzi-meaning"
    case meaningToHanzi = "meaning-hanzi"
    case concept
}

public enum ProgressStatus: String, Codable, Sendable {
    case learning, known
}

public enum StudyView: String, CaseIterable, Decodable, Sendable {
    case study, mastered, favorites
}

public enum RecallOutcome: Sendable {
    case missed, recalled
}

/// One directional card. `key` matches the web app's saved progress.
public struct StudyUnit: Sendable, Identifiable {
    public let key: String
    public let card: Card
    public let direction: Direction

    public var id: String { key }

    init(card: Card, direction: Direction) {
        self.key = "\(card.id)::\(direction.rawValue)"
        self.card = card
        self.direction = direction
    }
}

/// The same record the web app keeps, so signing in can later sync it unchanged.
/// Times are milliseconds since 1970. Absent counts mean zero.
public struct ProgressEntry: Codable, Equatable, Sendable {
    public let cardId: String
    public let direction: Direction
    public let status: ProgressStatus
    public let clientUpdatedAt: Int
    public let serverUpdatedAt: Int?
    public let resetAt: Int?
    public let schemaVersion: Int
    public let reviewStage: Int?
    public let lapses: Int?
    public let streak: Int?
    /// The days on which a card in Study was recalled since it was last missed, as YYYY-MM-DD.
    public let recallDays: [String]?
}

public struct FavoriteEntry: Codable, Equatable, Sendable {
    public let cardId: String
    public let favorite: Bool
    public let clientUpdatedAt: Int
    public let serverUpdatedAt: Int?
    public let resetAt: Int?
    public let schemaVersion: Int
}

/// What one device recorded on one day. Devices never share a record, so counts from
/// two of them add up. The totals are those after the day's last answer.
public struct StudyDay: Codable, Equatable, Sendable {
    /// Where the learner was, as YYYY-MM-DD.
    public let day: String
    /// The device's random name, or `StudyDays.estimateSource`.
    public let source: String
    public let answered: Int
    public let missed: Int
    public let recalled: Int
    public let mastered: Int
    public let learning: Int
    public let clientUpdatedAt: Int
    public let serverUpdatedAt: Int?
    public let resetAt: Int
    public let schemaVersion: Int

    var key: String { "\(day)_\(source)" }
}

public typealias StudyDayMap = [String: StudyDay]
public typealias ProgressMap = [String: ProgressEntry]
public typealias FavoriteMap = [String: FavoriteEntry]

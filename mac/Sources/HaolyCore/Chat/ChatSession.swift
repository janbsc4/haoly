import Foundation

/// What Léi answers: the next line of the conversation, or an explanation when asked for one.
public enum ChatReply: Codable, Equatable, Sendable {
    case conversation(Line)
    case explanation(String)

    public struct Line: Codable, Equatable, Sendable {
        public let chinese, pinyin, meaning, feedback, hint: String
        public let naturalness: Naturalness?
        public let practicedCardIds: [String]
    }

    /// How natural the learner's own sentence was.
    public struct Naturalness: Codable, Equatable, Sendable {
        public enum Level: String, Codable, Sendable {
            case natural, mostlyNatural = "mostly_natural", needsWork = "needs_work"
        }

        public let level: Level
        public let explanation, betterChinese: String
    }

    private enum CodingKeys: String, CodingKey { case kind, explanation }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self = try container.decodeIfPresent(String.self, forKey: .kind) == "explanation"
            ? .explanation(container.decode(String.self, forKey: .explanation))
            : .conversation(Line(from: decoder))
    }

    public func encode(to encoder: any Encoder) throws {
        switch self {
        case .conversation(let line): try line.encode(to: encoder)
        case .explanation(let text):
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode("explanation", forKey: .kind)
            try container.encode(text, forKey: .explanation)
        }
    }

    public var line: Line? { if case .conversation(let line) = self { line } else { nil } }

    /// What Léi is told it said.
    var content: String {
        switch self {
        case .conversation(let line): line.chinese
        case .explanation(let text): text
        }
    }
}

/// A conversation as it is kept on this Mac.
public struct ChatSession: Codable, Equatable, Sendable {
    public struct Turn: Codable, Equatable, Sendable {
        public let user: String
        public let reply: ChatReply
    }

    private static let keptTurns = 12
    private static let maxMessages = 24
    private static let maxCharacters = 12_000
    public static let maxMessageLength = 1500

    public private(set) var id = UUID()
    /// A topic of the cards, or empty to let Léi choose.
    public var topic = ""
    public private(set) var turns: [Turn] = []

    public init() {}

    public var practicedCardIds: Set<String> { Set(turns.flatMap { $0.reply.line?.practicedCardIds ?? [] }) }

    public mutating func add(_ message: String, _ reply: ChatReply) {
        turns = (turns + [Turn(user: message, reply: reply)]).suffix(Self.keptTurns)
    }

    /// The request for Léi's next reply, with as much of the conversation as it accepts.
    public func request(_ message: String, locale: AppLocale, state: LearnerState, cards: [Card]) -> ChatRequest {
        var messages = turns.flatMap {
            [ChatRequest.Message(role: "user", content: $0.user), .init(role: "assistant", content: $0.reply.content)]
        } + [.init(role: "user", content: message)]
        // JavaScript counts a string's length in UTF-16 units.
        while messages.count > 2,
              messages.count > Self.maxMessages || messages.reduce(0, { $0 + $1.content.utf16.count }) > Self.maxCharacters {
            messages.removeFirst(2)
        }
        let known = Set(cards.map(\.id))
        return ChatRequest(
            sessionId: id.uuidString.lowercased(), locale: locale, topic: topic,
            progress: state.progress.values.filter { known.contains($0.cardId) }.map {
                .init(cardId: $0.cardId, direction: $0.direction, status: $0.status)
            },
            messages: messages
        )
    }
}

// MARK: - Saving

extension ChatSession {
    /// The file of one learner's conversation; `uid` is nil for a guest.
    public static func file(of uid: String?, locale: AppLocale, in directory: URL) -> URL {
        directory.appending(path: "\(prefix(uid))\(locale.rawValue).json")
    }

    static func deleteAll(of uid: String, in directory: URL) {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        for file in files where file.lastPathComponent.hasPrefix(prefix(uid)) { try? FileManager.default.removeItem(at: file) }
    }

    private static func prefix(_ uid: String?) -> String { "chat-\(uid ?? "guest")-" }
}

/// The Worker checks this against `chatRequestSchema` in `shared/chat.ts`.
public struct ChatRequest: Encodable, Sendable {
    struct Progress: Encodable, Sendable {
        let cardId: String
        let direction: Direction
        let status: ProgressStatus
    }
    struct Message: Encodable, Sendable { let role, content: String }

    let sessionId: String
    let locale: AppLocale
    let supportsExplanations = true
    let topic: String
    let progress: [Progress]
    let messages: [Message]
}

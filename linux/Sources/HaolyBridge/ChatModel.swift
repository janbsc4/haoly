import Foundation
import HaolyCore

/// The conversation with Léi. A reply still arrives while the learner looks at a card.
final class ChatModel {
    /// By which the server counts a guest's messages. Random, and says nothing about them.
    private struct Guest: Codable {
        var id = UUID()
        var used = 0
    }

    private let learner: Learner
    private let account: AccountModel
    private let client: ChatClient?
    private let onChange: () -> Void
    private let pinyin: PinyinReadings
    private(set) var session = ChatSession()
    /// The message Léi is answering. The one that only starts a conversation is not shown.
    private(set) var pending: String?
    private(set) var isBusy = false
    private(set) var failure: ChatFailure?
    private(set) var remaining: Int?
    private var guest: Guest
    /// Whose conversation this is, and in which language.
    private var owner: String?

    init(learner: Learner, account: AccountModel, backend: Backend?, onChange: @escaping () -> Void) {
        self.learner = learner
        self.account = account
        self.onChange = onChange
        client = backend?.chatURL.map { ChatClient(url: $0) }
        pinyin = learner.library.pinyinReadings
        guest = Self.read(Self.guestFile(learner.directory)) ?? Guest()
        open()
    }

    var isAvailable: Bool { client != nil }
    var isGuest: Bool { learner.uid == nil }
    var isOutOfMessages: Bool { isGuest && remaining == 0 }
    private var copy: ChatStrings { learner.library.strings[learner.locale].chat }

    // MARK: Saving

    private static func guestFile(_ directory: URL) -> URL { directory.appending(path: "chat-guest.json") }
    private static func prefix(_ uid: String?) -> String { "chat-\(uid ?? "guest")-" }
    private var file: URL {
        learner.directory.appending(path: "\(Self.prefix(learner.uid))\(learner.locale.rawValue).json")
    }

    private static func read<Value: Decodable>(_ file: URL) -> Value? {
        (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(Value.self, from: $0) }
    }

    static func deleteConversations(of uid: String, in directory: URL) {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        for file in files where file.lastPathComponent.hasPrefix(prefix(uid)) { try? FileManager.default.removeItem(at: file) }
    }

    /// Reads the conversation of whoever is studying now, unless it is already open.
    func open() {
        let owner = Self.prefix(learner.uid) + learner.locale.rawValue
        guard owner != self.owner else { return }
        self.owner = owner
        session = Self.read(file) ?? ChatSession()
        failure = nil
        remaining = isGuest ? ChatClient.guestLimit - guest.used : nil
    }

    private func save() {
        if session.turns.isEmpty {
            try? FileManager.default.removeItem(at: file)
        } else {
            try? JSONEncoder().encode(session).write(to: file, options: .atomic)
        }
    }

    // MARK: Talking

    var topic: String {
        get { session.topic }
        set { session.topic = newValue }
    }

    func start() async -> Bool { await send(copy.startMessage, isShown: false) }

    /// Returns whether Léi answered; otherwise the learner should get their message back.
    func send(_ message: String, isShown: Bool = true) async -> Bool {
        let message = String(message.prefix(ChatSession.maxMessageLength))
        guard let client, !isBusy, !isOutOfMessages else { return false }
        isBusy = true
        failure = nil
        pending = isShown ? message : nil
        let owner = owner
        let sender: ChatClient.Learner = if !isGuest, let client = account.client { .account(client) } else { .guest(guest.id) }
        let request = session.request(message, locale: learner.locale, state: learner.state, cards: learner.library.cards)
        onChange()
        let result: Result<ChatResponse, ChatError>
        do throws(ChatError) { result = .success(try await client.send(request, as: sender)) } catch { result = .failure(error) }
        isBusy = false
        pending = nil
        defer { onChange() }
        // Someone else has signed in, or the language changed.
        guard owner == self.owner else { return true }
        switch result {
        case .success(let response):
            session.add(message, response.reply)
            save()
            count(response.remaining)
            return true
        case .failure(let error):
            failure = error.failure
            if let remaining = error.remaining { count(remaining) }
            return false
        }
    }

    private func count(_ remaining: Int) {
        self.remaining = remaining
        guard isGuest else { return }
        guest.used = min(max(ChatClient.guestLimit - remaining, 0), ChatClient.guestLimit)
        try? JSONEncoder().encode(guest).write(to: Self.guestFile(learner.directory), options: .atomic)
    }

    func startOver() {
        guard !isBusy else { return }
        session = ChatSession()
        failure = nil
        save()
    }

    // MARK: What the interface shows

    struct Shown: Encodable {
        struct Turn: Encodable {
            /// Nil when the learner only asked to start.
            var user: String?
            var explanation: String?
            var line: ChatReply.Line?
            /// One reading per character of `line`, or nil when the two do not line up.
            var readings: [String]?
            var level: String?
            /// Why the learner's sentence sounds as natural as it does.
            var assessment: String?
        }

        let isAvailable, isGuest, isBusy, isOutOfMessages: Bool
        let topic: String
        let topics: [String]
        let turns: [Turn]
        let pending, failure: String?
        let needsVerification, needsSignIn: Bool
        let remaining: Int?
        let practiced: [String]
    }

    var shown: Shown {
        let studied = Set(learner.state.progress.values.map(\.cardId))
        let topics = Set(learner.library.cards.filter { studied.contains($0.id) }.map(\.topic))
        let practiced = session.practicedCardIds
        return Shown(
            isAvailable: isAvailable, isGuest: isGuest, isBusy: isBusy, isOutOfMessages: isOutOfMessages,
            topic: topic,
            // Only topics the learner has cards of, in the order of the filter.
            topics: learner.library.strings[learner.locale].filters.topics.map(\.id).filter(topics.contains),
            turns: session.turns.map(shown),
            pending: pending, failure: failure.map(copy.message),
            needsVerification: failure == .emailUnverified, needsSignIn: failure == .signedOut || isOutOfMessages,
            remaining: remaining,
            practiced: learner.library.cards.map(\.id).filter(practiced.contains)
        )
    }

    private func shown(_ turn: ChatSession.Turn) -> Shown.Turn {
        var shown = Shown.Turn(user: turn.user == copy.startMessage ? nil : turn.user)
        switch turn.reply {
        case .explanation(let text): shown.explanation = text
        case .conversation(let line):
            shown.line = line
            shown.readings = pinyin.text(line.chinese, line.pinyin).readings
            shown.level = line.naturalness?.level.rawValue
            shown.assessment = line.naturalness.map(copy.explanation)
        }
        return shown
    }
}

import Foundation
import Observation

/// By which the server counts a guest's messages. Random, and says nothing about them.
public struct ChatGuest: Codable, Sendable {
    public var id: UUID
    public var used: Int

    public init(id: UUID = UUID(), used: Int = 0) {
        self.id = id
        self.used = used
    }
}

/// The conversation with Léi of whoever is studying, in their language. It outlives its
/// screen, so a reply still arrives while the learner looks at a card.
@MainActor @Observable public final class ChatModel: LearnerFollower {
    /// What came of a message.
    public enum Outcome: Equatable, Sendable {
        case answered(ChatReply)
        /// The draft holds the message again.
        case unanswered
        /// Someone else is studying now, or in another language, so the reply is gone.
        case abandoned
    }

    public private(set) var session = ChatSession()
    public var draft = ""
    /// Whether a card came with a question before the conversation started.
    private var hasQuestion = false
    /// The message Léi is answering. The one that only starts a conversation is not shown.
    public private(set) var pending: String?
    public private(set) var isBusy = false
    public private(set) var failure: ChatFailure?
    public private(set) var remaining: Int?
    /// Changes when another conversation opens.
    public private(set) var conversation = ""

    @ObservationIgnored public let pinyin: PinyinReadings
    @ObservationIgnored private let learner: LearnerModel
    @ObservationIgnored private let account: AccountModel
    @ObservationIgnored private let client: ChatClient?
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored private var guest: ChatGuest
    @ObservationIgnored private let saveGuest: (ChatGuest) -> Void

    /// Without a directory conversations are not kept.
    public init(
        learner: LearnerModel, account: AccountModel, backend: Backend?, transport: Transport = .live, directory: URL?,
        guest: ChatGuest, saveGuest: @escaping (ChatGuest) -> Void
    ) {
        self.learner = learner
        self.account = account
        self.directory = directory
        self.guest = guest
        self.saveGuest = saveGuest
        client = backend?.chatURL.map { ChatClient(url: $0, transport: transport) }
        pinyin = learner.library.pinyinReadings
        open()
        learner.follow(self)
    }

    public var isAvailable: Bool { client != nil }
    public var isGuest: Bool { learner.uid == nil }
    public var isOutOfMessages: Bool { isGuest && remaining == 0 }
    private var copy: ChatStrings { learner.strings.chat }

    // MARK: Whose conversation it is

    public func learnerChanged(opened: Set<String>, startedOver: Bool) { open() }
    public func languageChanged() { open() }

    /// Reads the conversation of whoever is studying now, unless it is already open.
    private func open() {
        let conversation = "\(learner.uid ?? "guest") \(learner.locale.rawValue)"
        guard conversation != self.conversation else { return }
        self.conversation = conversation
        session = file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(ChatSession.self, from: $0) }
            ?? ChatSession()
        draft = ""
        hasQuestion = false
        pending = nil
        failure = nil
        remaining = isGuest ? ChatClient.guestLimit - guest.used : nil
    }

    private var file: URL? {
        directory.map { ChatSession.file(of: learner.uid, locale: learner.locale, in: $0) }
    }

    private func save() {
        guard let file else { return }
        if session.turns.isEmpty {
            try? FileManager.default.removeItem(at: file)
        } else {
            try? JSONEncoder().encode(session).write(to: file, options: .atomic)
        }
    }

    // MARK: Talking

    /// Only topics the learner has cards of, in the order of the filter.
    public var topics: [Strings.Filters.Topic] {
        let studied = Set(learner.state.progress.values.map(\.cardId))
        let topics = Set(learner.library.cards.filter { studied.contains($0.id) }.map(\.topic))
        return learner.strings.filters.topics.filter { topics.contains($0.id) }
    }

    public var topic: String {
        get { session.topic }
        set { session.topic = newValue }
    }

    public var practicedCards: [Card] {
        let ids = session.practicedCardIds
        return learner.library.cards.filter { ids.contains($0.id) }
    }

    /// Before the first message there is only a button to start with, unless a card asks something.
    public var showsComposer: Bool { hasQuestion || !session.turns.isEmpty }
    public var canAsk: Bool { isAvailable && !isOutOfMessages }

    /// Writes a question about a word without sending it, after what the learner has already written.
    public func ask(about word: String) {
        hasQuestion = true
        let question = learner.locale.text("¿Cómo se usa «\(word)»?", "How do I use “\(word)”?")
        draft = draft.isEmpty ? question : "\(draft) \(word)"
    }

    public func start() async -> Outcome { await send(copy.startMessage, isShown: false) }

    public func sendDraft() async -> Outcome {
        let message = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty else { return .unanswered }
        return await send(String(message.prefix(ChatSession.maxMessageLength)), isShown: true)
    }

    private func send(_ message: String, isShown: Bool) async -> Outcome {
        guard let client, !isBusy, !isOutOfMessages else { return .unanswered }
        isBusy = true
        failure = nil
        pending = isShown ? message : nil
        if isShown { draft = "" }
        let conversation = conversation
        let sender: ChatClient.Learner
        if !isGuest, let client = account.client {
            sender = .account(client)
        } else {
            // The server counts this message even if its answer gets lost.
            saveGuest(guest)
            sender = .guest(guest.id)
        }
        let request = session.request(message, locale: learner.locale, state: learner.state, cards: learner.library.cards)
        let result: Result<ChatResponse, ChatError>
        do throws(ChatError) { result = .success(try await client.send(request, as: sender)) } catch { result = .failure(error) }
        isBusy = false
        guard conversation == self.conversation else { return .abandoned }
        pending = nil
        switch result {
        case .success(let response):
            session.add(message, response.reply)
            save()
            count(response.remaining)
            return .answered(response.reply)
        case .failure(let error):
            failure = error.failure
            if isShown, draft.isEmpty { draft = message }
            if let remaining = error.remaining { count(remaining) }
            return .unanswered
        }
    }

    private func count(_ remaining: Int) {
        self.remaining = remaining
        guard isGuest else { return }
        guest.used = min(max(ChatClient.guestLimit - remaining, 0), ChatClient.guestLimit)
        saveGuest(guest)
    }

    public func startOver() {
        guard !isBusy else { return }
        session = ChatSession()
        failure = nil
        save()
    }

    /// The first message of a conversation says nothing the learner wrote.
    public func isShown(_ turn: ChatSession.Turn) -> Bool { turn.user != copy.startMessage }
}

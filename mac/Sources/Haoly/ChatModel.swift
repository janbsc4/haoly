import Foundation
import HaolyCore
import Observation

/// The conversation with Léi. It outlives its screen, so a reply still arrives while
/// the learner looks at a card.
@Observable
final class ChatModel {
    let learner: Learner
    let account: AccountModel
    private(set) var session = ChatSession()
    var draft = ""
    /// Whether a card came with a question before the conversation started.
    private var hasQuestion = false
    /// The message Léi is answering. The one that only starts a conversation is not shown.
    private(set) var pending: String?
    private(set) var isBusy = false
    private(set) var failure: ChatFailure?
    private(set) var remaining: Int?
    var autoplays = UserDefaults.standard.bool(forKey: "chatAutoplay") {
        didSet { UserDefaults.standard.set(autoplays, forKey: "chatAutoplay") }
    }

    @ObservationIgnored private let client: ChatClient?
    @ObservationIgnored private let directory: URL?
    @ObservationIgnored let pinyin: PinyinReadings
    /// Whose conversation this is, and in which language.
    @ObservationIgnored private var owner: String?

    init(learner: Learner, account: AccountModel, backend: Backend?, directory: URL?) {
        self.learner = learner
        self.account = account
        self.directory = directory
        client = backend?.chatURL.map { ChatClient(url: $0) }
        pinyin = learner.library.pinyinReadings
        open()
    }

    var isAvailable: Bool { client != nil }
    var isGuest: Bool { learner.uid == nil }
    var isOutOfMessages: Bool { isGuest && remaining == 0 }
    private var copy: ChatStrings { learner.strings.chat }

    // MARK: Saving

    private static func prefix(_ uid: String?) -> String { "chat-\(uid ?? "guest")-" }

    private var file: URL? {
        directory?.appending(path: "\(Self.prefix(learner.uid))\(learner.locale.rawValue).json")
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
        session = file.flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(ChatSession.self, from: $0) }
            ?? ChatSession()
        draft = ""
        hasQuestion = false
        failure = nil
        remaining = isGuest ? ChatClient.guestLimit - Guest.used : nil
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

    /// Only topics the learner has cards of, in the order of the cards.
    var topics: [Strings.Filters.Topic] {
        let studied = Set(learner.state.progress.values.map(\.cardId))
        let topics = Set(learner.library.cards.filter { studied.contains($0.id) }.map(\.topic))
        return learner.strings.filters.topics.filter { topics.contains($0.id) }
    }

    var topic: String {
        get { session.topic }
        set { session.topic = newValue }
    }

    var practicedCards: [Card] {
        let ids = session.practicedCardIds
        return learner.library.cards.filter { ids.contains($0.id) }
    }

    /// Before the first message there is only a button to start with, unless a card asks something.
    var showsComposer: Bool { hasQuestion || !session.turns.isEmpty }
    var canAsk: Bool { isAvailable && !isOutOfMessages }

    /// Writes a question about a word without sending it, after what the learner has already written.
    func ask(about word: String) {
        open()
        hasQuestion = true
        let question = learner.locale.text("¿Cómo se usa «\(word)»?", "How do I use “\(word)”?")
        draft = draft.isEmpty ? question : "\(draft) \(word)"
    }

    func start() { send(copy.startMessage, isShown: false) }

    func sendDraft() {
        let message = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !message.isEmpty else { return }
        send(String(message.prefix(ChatSession.maxMessageLength)), isShown: true)
    }

    private func send(_ message: String, isShown: Bool) {
        guard let client, !isBusy, !isOutOfMessages else { return }
        isBusy = true
        failure = nil
        pending = isShown ? message : nil
        if isShown { draft = "" }
        let owner = owner
        let sender: ChatClient.Learner = if !isGuest, let account = account.client { .account(account) } else { .guest(Guest.id) }
        let request = session.request(message, locale: learner.locale, state: learner.state, cards: learner.library.cards)
        Task {
            let result = await Result { try await client.send(request, as: sender) }
            isBusy = false
            pending = nil
            // Someone else has signed in, or the language changed.
            guard owner == self.owner else { return }
            switch result {
            case .success(let response):
                session.add(message, response.reply)
                save()
                count(response.remaining)
                if autoplays, let line = response.reply.line { learner.speak(line.chinese) }
            case .failure(let error):
                failure = (error as? ChatError)?.failure ?? .unavailable
                if isShown, draft.isEmpty { draft = message }
                if let remaining = (error as? ChatError)?.remaining { count(remaining) }
            }
        }
    }

    private func count(_ remaining: Int) {
        self.remaining = remaining
        if isGuest { Guest.used = min(max(ChatClient.guestLimit - remaining, 0), ChatClient.guestLimit) }
    }

    func startOver() {
        session = ChatSession()
        failure = nil
        save()
    }

    /// The first message of a conversation says nothing the learner wrote.
    func isShown(_ turn: ChatSession.Turn) -> Bool { turn.user != copy.startMessage }

    /// A random number for this Mac, by which the server counts a guest's messages.
    private enum Guest {
        static var id: UUID {
            if let id = UserDefaults.standard.string(forKey: "chatGuest").flatMap(UUID.init) { return id }
            let id = UUID()
            UserDefaults.standard.set(id.uuidString, forKey: "chatGuest")
            return id
        }
        static var used: Int {
            get { UserDefaults.standard.integer(forKey: "chatGuestUsed") }
            set { UserDefaults.standard.set(newValue, forKey: "chatGuestUsed") }
        }
    }
}

extension Result where Failure == any Error {
    fileprivate init(_ work: () async throws -> Success) async {
        do { self = .success(try await work()) } catch { self = .failure(error) }
    }
}

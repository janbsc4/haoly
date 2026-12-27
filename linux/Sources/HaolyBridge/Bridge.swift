import Dispatch
import Foundation
import HaolyCore
import Observation

/// What the Qt app talks to, through the C functions at the end of this file and `app/haoly.h`.
/// It only answers with what follows from the rules: cards, packs and copy are the interface's
/// to read from `library.json`.
final class Bridge {
    static var shared: Bridge?

    let learner: LearnerModel
    let session: SessionModel
    let history = UndoHistory()
    let account: AccountModel
    let chat: ChatModel
    private let content: URL
    private let host: Host
    private let drills: DrillMaker
    private var drill = DrillSession(kind: .tones, rounds: [])

    init(resources: URL, directory: URL, locale: AppLocale, host: Host) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        self.host = host
        let store = ContentStore(
            bundled: resources, updates: directory.appending(path: "content"), sha256: host.sha256
        )
        content = store.newest
        let library = try Library(contentsOf: content.appending(path: "library.json"))
        let search = try CardSearch(contentsOf: content.appending(path: "search.json"), cards: library.cards)
        learner = LearnerModel(
            library: library, search: { search }, directory: directory,
            uid: AccountModel.savedAccount(directory)?.uid, locale: locale
        )
        session = SessionModel(learner: learner)
        drills = try DrillMaker(contentsOf: content.appending(path: "listening.json"), cards: library.cards)
        let backend = (try? Data(contentsOf: resources.appending(path: "backend.json")))
            .flatMap { try? JSONDecoder().decode(Backend?.self, from: $0) }
        account = AccountModel(
            learner: learner, backend: backend,
            place: .init(directory: directory, secrets: HostSecrets(host: host))
        )
        let guestFile = directory.appending(path: "chat-guest.json")
        chat = ChatModel(
            learner: learner, account: account, backend: backend, directory: directory,
            guest: (try? Data(contentsOf: guestFile)).flatMap { try? JSONDecoder().decode(ChatGuest.self, from: $0) }
                ?? ChatGuest(),
            saveGuest: { try? JSONEncoder().encode($0).write(to: guestFile, options: .atomic) }
        )
        session.onForgetUndo = { [history] in history.clear() }
        follow()

        Task.detached(priority: .background) { [content] in
            // After the launch. A failure only means trying again another day.
            try? await Task.sleep(for: .seconds(5))
            _ = try? await store.update(from: content)
        }
    }

    var contentPath: String { content.path }

    /// Tells the interface what changes without a command of its own.
    private func follow() {
        withObservationTracking {
            _ = (account.account, account.mustSignInAgain, account.engine?.status, learner.savingFailed)
            _ = (chat.session, chat.isBusy, chat.failure, chat.remaining)
        } onChange: { [weak self] in
            // This comes just before the change.
            Task { @MainActor [weak self] in
                self?.follow()
                self?.host.changed()
            }
        }
    }

    // MARK: Commands

    enum Failure: Error { case unknownCommand(String), badArguments(String) }

    /// The arguments of every command; each uses its own.
    struct Arguments: Decodable {
        var id, locale, view, query, topic, kind, choice, range: String?
        var number: Int?
        var email, password, new, message: String?
        var code, verifier, redirect, guest: String?
        var discarding: Bool?
        var version, refused, folder: String?

        fileprivate func value<Value: RawRepresentable>(_ text: String?) throws -> Value where Value.RawValue == String {
            guard let text, let value = Value(rawValue: text) else { throw Failure.badArguments(text ?? "nothing") }
            return value
        }

        fileprivate func text(_ path: KeyPath<Arguments, String?>) throws -> String {
            guard let text = self[keyPath: path] else { throw Failure.badArguments("\(path)") }
            return text
        }
    }

    func call(_ command: String, _ arguments: Arguments) throws -> any Encodable {
        switch command {
        case "state": break
        case "locale": learner.locale = try arguments.value(arguments.locale)
        case "view": session.show(try arguments.value(arguments.view))
        case "filter":
            session.apply(CardFilter(
                query: arguments.query ?? "", topic: arguments.topic, kind: arguments.kind.flatMap(CardKind.init)
            ))
        case "review":
            let id = try arguments.text(\.id)
            if let card = learner.library.cards.first(where: { $0.id == id }) { session.review(card) }
        case "reveal": session.reveal()
        case "choose":
            switch arguments.choice {
            case "missed": history.add(session.choose(.missed))
            case "primary": history.add(session.choose(.primary))
            case "secondary": history.add(session.choose(.secondary))
            default: throw Failure.badArguments(arguments.choice ?? "nothing")
            }
        case "skip": history.add(session.skip())
        case "favorite": history.add(session.toggleFavorite())
        case "restart": session.restart()
        case "undo": history.undo(in: session)
        case "redo": history.redo(in: session)
        case "openPack":
            let id = try arguments.text(\.id)
            if let pack = learner.library.packs.first(where: { $0.id == id }) { learner.open(pack) }
        case "refresh": account.refresh()
        case "sync": account.syncNow()
        case "stats": return try StatsShown(learner, arguments.range.map { _ in try arguments.value(arguments.range) })

        case "drill": return DrillShown(drill, learner.locale)
        case "drill.start":
            let kind: DrillKind = try arguments.value(arguments.kind)
            drill = DrillSession(kind: kind, rounds: drills.drill(
                kind, openPackIds: Set(learner.state.openPackIds),
                seenCardIds: Set(learner.state.progress.values.map(\.cardId)), locale: learner.locale,
                random: { .random(in: 0..<1) }
            ))
            return DrillShown(drill, learner.locale)
        case "drill.answer":
            guard let number = arguments.number else { throw Failure.badArguments("nothing") }
            if drill.kind == .tones {
                if let tone = Tone(rawValue: number) { drill.pick(tone) }
            } else {
                drill.choose(number)
            }
            return DrillShown(drill, learner.locale)
        case "drill.undo":
            drill.undoPick()
            return DrillShown(drill, learner.locale)
        case "drill.next":
            drill.next()
            return DrillShown(drill, learner.locale)

        case "chat": return ChatShown(chat, learner)
        case "chat.topic":
            chat.topic = arguments.topic ?? ""
            return ChatShown(chat, learner)
        case "chat.clear":
            chat.startOver()
            return ChatShown(chat, learner)
        case "quit": learner.finishSaving()
        default: throw Failure.unknownCommand(command)
        }
        return StateShown(self)
    }

    struct Reply: Encodable {
        /// Whether it did what was asked.
        var done = true
        /// What to tell the learner, and the kind of failure for those who treat some apart.
        var problem, failure: String?
        /// How to read aloud what Léi has just said.
        var pinyin: String?
        /// The newer version that was downloaded, if there is one.
        var update: AppUpdate.Download?

        init(done: Bool = true) { self.done = done }

        init(_ outcome: ChatModel.Outcome) {
            switch outcome {
            case .answered(let reply): pinyin = reply.line?.pinyin
            case .unanswered: done = false
            case .abandoned: break
            }
        }
    }

    /// Commands that wait for a server.
    func request(_ command: String, _ arguments: Arguments) async throws -> Reply {
        switch command {
        case "signIn":
            let (email, password) = try (arguments.text(\.email), arguments.text(\.password))
            try await account.signIn(email: email, password: password, guest: arguments.value(arguments.guest))
        case "createAccount":
            let (email, password) = try (arguments.text(\.email), arguments.text(\.password))
            try await account.createAccount(email: email, password: password)
        case "resetPassword": try await account.sendPasswordReset(email: arguments.text(\.email))
        case "sendVerification": try await account.sendVerification()
        case "signOut": return Reply(done: await account.signOut(discarding: arguments.discarding ?? false))
        case "changePassword":
            try await account.changePassword(current: arguments.text(\.password), new: arguments.text(\.new))
        case "addPassword": try await account.addPassword(arguments.text(\.new))
        case "google.signIn": try await account.signIn(
            googleIdToken: googleToken(arguments), guest: arguments.value(arguments.guest)
        )
        case "google.connect": try await account.connectGoogle(idToken: googleToken(arguments))
        case "google.confirm": try await account.confirmIdentity(googleIdToken: googleToken(arguments))
        case "confirm": try await account.confirmIdentity(password: arguments.text(\.password))
        case "startOver": try await account.startOver()
        case "deleteAccount": try await account.deleteAccount()
        case "chat.start": return Reply(await chat.start())
        case "chat.send":
            chat.draft = try arguments.text(\.message)
            return Reply(await chat.sendDraft())
        case "update":
            var reply = Reply()
            reply.update = try await AppUpdate().download(
                newerThan: arguments.text(\.version), refused: arguments.refused,
                to: URL(filePath: arguments.text(\.folder))
            )
            return reply
        default: throw Failure.unknownCommand(command)
        }
        return Reply()
    }

    private func googleToken(_ arguments: Arguments) async throws -> String {
        try await account.googleIdToken(
            code: arguments.text(\.code), verifier: arguments.text(\.verifier), redirect: arguments.text(\.redirect)
        )
    }

    // MARK: From C

    fileprivate static func arguments(_ json: String) throws -> Arguments {
        try JSONDecoder().decode(Arguments.self, from: Data(json.utf8))
    }

    fileprivate func call(_ command: String, json: String) -> String {
        do {
            return try Self.encode(call(command, Self.arguments(json)))
        } catch {
            // The interface asked for something that does not exist, which only a mistake in it can do.
            fatalError("\(command) \(json): \(error)")
        }
    }

    fileprivate func request(_ id: Int32, _ command: String, json: String) {
        Task {
            var reply: Reply
            do {
                reply = try await request(command, Self.arguments(json))
            } catch {
                reply = Reply(done: false)
                reply.problem = learner.strings.account.message(error)
                reply.failure = (error as? AccountError).map { "\($0)" } ?? "generic"
            }
            host.reply(id, (try? Self.encode(reply)) ?? "{}")
        }
    }

    private static func encode(_ value: any Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }
}

/// The functions the Qt app gives, in the order of `haoly_host`.
struct Host: Sendable {
    let changed: @Sendable () -> Void
    let reply: @Sendable (Int32, String) -> Void
    let sha256: @Sendable (Data) -> String
    let readSecret: @Sendable () -> String?
    let writeSecret: @Sendable (String?) -> Bool
}

/// Keeps the sign-in in the desktop's keyring, which the Qt app reaches.
private struct HostSecrets: SecretStore {
    struct NotSaved: Error {}
    let host: Host

    nonisolated func read() -> String? { host.readSecret() }
    nonisolated func write(_ secret: String?) throws {
        if !host.writeSecret(secret) { throw NotSaved() }
    }
}

// MARK: - C functions

private nonisolated struct CHost {
    let changed: @convention(c) () -> Void
    let reply: @convention(c) (Int32, UnsafePointer<CChar>) -> Void
    let sha256: @convention(c) (UnsafePointer<UInt8>?, Int, UnsafeMutablePointer<UInt8>) -> Void
    let readSecret: @convention(c) () -> UnsafeMutablePointer<CChar>?
    let writeSecret: @convention(c) (UnsafePointer<CChar>?) -> Int32

    var host: Host {
        Host(
            changed: { [changed] in changed() },
            reply: { [reply] id, json in json.withCString { reply(id, $0) } },
            sha256: { [sha256] data in
                var digest = [UInt8](repeating: 0, count: 32)
                data.withUnsafeBytes { sha256($0.bindMemory(to: UInt8.self).baseAddress, data.count, &digest) }
                return digest.map { String(format: "%02x", $0) }.joined()
            },
            readSecret: { [readSecret] in
                guard let text = readSecret() else { return nil }
                defer { free(text) }
                return String(cString: text)
            },
            writeSecret: { [writeSecret] secret in
                guard let secret else { return writeSecret(nil) != 0 }
                return secret.withCString { writeSecret($0) } != 0
            }
        )
    }
}

// How another event loop runs the main queue: Foundation's own run loop uses the same two.
@_silgen_name("_dispatch_get_main_queue_handle_4CF")
private nonisolated func mainQueueHandle() -> Int32
@_silgen_name("_dispatch_main_queue_callback_4CF")
private nonisolated func runMainQueue(_ message: UnsafeMutableRawPointer?)

@_cdecl("haoly_start")
public nonisolated func start(
    _ resources: UnsafePointer<CChar>, _ data: UnsafePointer<CChar>, _ locale: UnsafePointer<CChar>,
    _ host: UnsafeRawPointer
) -> Int32 {
    let (resources, data, locale) = (String(cString: resources), String(cString: data), String(cString: locale))
    let functions = host.load(as: CHost.self).host
    return MainActor.assumeIsolated {
        do {
            Bridge.shared = try Bridge(
                resources: URL(filePath: resources), directory: URL(filePath: data),
                locale: AppLocale(rawValue: locale) ?? .en, host: functions
            )
            return mainQueueHandle()
        } catch {
            FileHandle.standardError.write(Data("Haoly could not read its cards: \(error)\n".utf8))
            return -1
        }
    }
}

@_cdecl("haoly_run_pending")
public nonisolated func runPending() {
    var count: UInt64 = 0
    // Libdispatch signals again if work arrives while this runs.
    _ = read(mainQueueHandle(), &count, 8)
    runMainQueue(nil)
}

@_cdecl("haoly_call")
public nonisolated func call(_ command: UnsafePointer<CChar>, _ json: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>? {
    let (command, json) = (String(cString: command), String(cString: json))
    return strdup(MainActor.assumeIsolated { Bridge.shared!.call(command, json: json) })
}

@_cdecl("haoly_request")
public nonisolated func request(_ id: Int32, _ command: UnsafePointer<CChar>, _ json: UnsafePointer<CChar>) {
    let (command, json) = (String(cString: command), String(cString: json))
    MainActor.assumeIsolated { Bridge.shared!.request(id, command, json: json) }
}

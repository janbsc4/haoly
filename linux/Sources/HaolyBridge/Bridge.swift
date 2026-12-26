import Dispatch
import Foundation
import HaolyCore

/// What the Qt app talks to, through the C functions at the end of this file and `app/haoly.h`.
/// It only answers with what follows from the rules: cards, packs and copy are the interface's
/// to read from `library.json`.
final class Bridge {
    static var shared: Bridge?

    let learner: Learner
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
        learner = try Learner(
            content: content, directory: directory, uid: AccountModel.savedAccount(directory)?.uid, locale: locale
        )
        drills = try DrillMaker(contentsOf: content.appending(path: "listening.json"), cards: learner.library.cards)
        let backend = (try? Data(contentsOf: resources.appending(path: "backend.json")))
            .flatMap { try? JSONDecoder().decode(Backend?.self, from: $0) }
        account = AccountModel(learner: learner, backend: backend, secrets: HostSecrets(host: host), onChange: host.changed)
        chat = ChatModel(learner: learner, account: account, backend: backend, onChange: host.changed)

        Task.detached(priority: .background) { [content] in
            // After the launch. A failure only means trying again another day.
            try? await Task.sleep(for: .seconds(5))
            _ = try? await store.update(from: content)
        }
    }

    var contentPath: String { content.path }
    func changed() { host.changed() }

    // MARK: Commands

    enum Failure: Error { case unknownCommand(String), badArguments(String) }

    /// The arguments of every command; each uses its own.
    struct Arguments: Decodable {
        var id, locale, view, query, topic, kind, choice, range: String?
        var number: Int?
        var email, password, new, message: String?
        var code, verifier, redirect: String?
        var discarding: Bool?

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
        case "locale":
            learner.locale = try arguments.value(arguments.locale)
            chat.open()
        case "view": learner.show(try arguments.value(arguments.view))
        case "filter":
            learner.apply(CardFilter(
                query: arguments.query ?? "", topic: arguments.topic, kind: arguments.kind.flatMap(CardKind.init)
            ))
        case "review": learner.review(try arguments.text(\.id))
        case "reveal": learner.reveal()
        case "choose":
            switch arguments.choice {
            case "missed": learner.choose(.missed)
            case "primary": learner.choose(.primary)
            case "secondary": learner.choose(.secondary)
            default: throw Failure.badArguments(arguments.choice ?? "nothing")
            }
        case "skip": learner.skip()
        case "favorite": learner.toggleFavorite()
        case "restart": learner.restart()
        case "undo": learner.undo()
        case "redo": learner.redo()
        case "openPack": learner.open(try arguments.text(\.id))
        case "refresh": account.refresh()
        case "sync": account.syncNow()
        case "stats": return try StatsShown(learner, arguments.range.map { _ in try arguments.value(arguments.range) })

        case "drill": return DrillShown(drill, learner.locale)
        case "drill.start":
            let kind: DrillKind = try arguments.value(arguments.kind)
            drill = DrillSession(kind: kind, rounds: drills.drill(
                kind, openPackIds: Set(learner.state.openPackIds),
                seenCardIds: Set(learner.state.progress.values.map(\.cardId)), locale: learner.locale,
                random: Learner.random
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

        case "chat": return chat.shown
        case "chat.topic":
            chat.topic = arguments.topic ?? ""
            return chat.shown
        case "chat.clear":
            chat.startOver()
            return chat.shown
        case "quit": learner.finishSaving()
        default: throw Failure.unknownCommand(command)
        }
        return StateShown(self)
    }

    /// Commands that wait for a server. True means it did what was asked.
    func request(_ command: String, _ arguments: Arguments) async throws -> Bool {
        let locale = learner.locale
        switch command {
        case "signIn":
            let (email, password) = try (arguments.text(\.email), arguments.text(\.password))
            try await account.finish { try await $0.signIn(email: email, password: password) }
        case "createAccount":
            let (email, password) = try (arguments.text(\.email), arguments.text(\.password))
            try await account.finish { try await $0.createAccount(email: email, password: password, locale: locale) }
        case "resetPassword":
            try await account.client?.sendPasswordReset(email: arguments.text(\.email), locale: locale)
        case "sendVerification": try await account.client?.sendVerification(locale: locale)
        case "signOut": return await account.signOut(discarding: arguments.discarding ?? false)
        case "changePassword":
            let (email, current, new) = try (
                account.account?.email ?? "", arguments.text(\.password), arguments.text(\.new)
            )
            try await account.update { try await $0.changePassword(email: email, current: current, new: new) }
        case "addPassword":
            let new = try arguments.text(\.new)
            try await account.update { try await $0.addPassword(new) }
        case "google.signIn":
            let token = try await googleToken(arguments)
            try await account.finish { try await $0.signIn(googleIdToken: token) }
        case "google.connect":
            let token = try await googleToken(arguments)
            try await account.update { try await $0.connectGoogle(idToken: token) }
        case "google.confirm":
            let token = try await googleToken(arguments)
            try await account.confirmIdentity { try await $0.signIn(googleIdToken: token) }
        case "confirm":
            let (email, password) = try (account.account?.email ?? "", arguments.text(\.password))
            try await account.confirmIdentity { try await $0.signIn(email: email, password: password) }
        case "startOver": try await account.startOver()
        case "deleteAccount": try await account.deleteAccount()
        case "chat.start": return await chat.start()
        case "chat.send": return await chat.send(try arguments.text(\.message))
        default: throw Failure.unknownCommand(command)
        }
        chat.open()
        return true
    }

    private func googleToken(_ arguments: Arguments) async throws -> String {
        try await account.googleToken(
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
        struct Reply: Encodable {
            var done = false
            /// What to tell the learner, and the kind of failure for those who treat some apart.
            var problem, failure: String?
        }
        Task {
            var reply = Reply()
            do {
                reply.done = try await request(command, Self.arguments(json))
            } catch {
                reply.problem = learner.library.strings[learner.locale].account.message(error)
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

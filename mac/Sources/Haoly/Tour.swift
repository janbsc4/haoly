import AppKit
import HaolyCore

/// Saves a picture of every screen, to look at after a change, then quits:
///
///     open -n mac/build/Haoly.app --args -tour /tmp/haoly -muted YES
///
/// It starts from an empty state and saves nothing. The app draws itself, so
/// this needs no permission to record the screen.
final class Tour {
    /// Where the conversation in the pictures is kept.
    static let folder = URL.temporaryDirectory.appending(path: "Haoly tour")

    private let learner: Learner
    private let account: AccountModel
    private let directory: URL

    init(learner: Learner, account: AccountModel, directory: URL) {
        self.learner = learner
        self.account = account
        self.directory = directory
    }

    func run(_ main: MainWindowController) async throws {
        guard let window = main.window else { return }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try saveConversation()
        for locale in AppLocale.allCases {
            learner.locale = locale
            try await visitEveryScreen(main.model, window, locale.rawValue)
        }
        NSApp.terminate(nil)
    }

    /// A conversation in Spanish. The pictures in English show the start of a new one.
    private func saveConversation() throws {
        try? FileManager.default.removeItem(at: Self.folder)
        try FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true)
        let turns = [
            ("…", #"{"chinese":"你好！你今天喝茶吗？","pinyin":"nǐ hǎo! nǐ jīntiān hē chá ma?","meaning":"","hint":"","feedback":"","practicedCardIds":[]}"#),
            ("我喝茶。", #"{"chinese":"很好！我也喝茶。","pinyin":"hěn hǎo! wǒ yě hē chá.","meaning":"","hint":"","feedback":"","naturalness":{"level":"natural","explanation":"","betterChinese":""},"practicedCardIds":[]}"#),
        ]
        var session = ChatSession()
        for (index, turn) in turns.enumerated() {
            let message = index == 0 ? learner.library.strings[.es].chat.startMessage : turn.0
            session.add(message, try JSONDecoder().decode(ChatReply.self, from: Data(turn.1.utf8)))
        }
        try JSONEncoder().encode(session).write(to: Self.folder.appending(path: "chat-guest-es.json"))
    }

    /// Presses a key as the learner would.
    private func press(_ key: String, in window: NSWindow) {
        guard let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber, context: nil, characters: key, charactersIgnoringModifiers: key,
            isARepeat: false, keyCode: 0
        ) else { return }
        window.sendEvent(event)
    }

    private func visitEveryScreen(_ model: StudyModel, _ window: NSWindow, _ prefix: String) async throws {
        learner.resetStudy()
        model.show(.study(.study))
        // 口 has a picture, and its pack is open from the start.
        model.apply(CardFilter(query: "口"))
        try await save(window, "\(prefix)-question")
        model.reveal()
        try await save(window, "\(prefix)-answer")
        model.choose(.secondary)
        model.toggleFavorite()
        model.apply(CardFilter(query: "nothing like this"))
        try await save(window, "\(prefix)-no-matches")
        model.apply(CardFilter())

        model.show(.study(.mastered))
        model.reveal()
        try await save(window, "\(prefix)-mastered")
        model.choose(.primary)
        try await save(window, "\(prefix)-mastered-done")
        model.show(.study(.favorites))
        model.reveal()
        try await save(window, "\(prefix)-favorites")

        model.show(.packs)
        try await save(window, "\(prefix)-packs")
        model.packToOpen = model.library.packs.first { !model.state.openPackIds.contains($0.id) }
        try await save(window, "\(prefix)-pack", ofSheet: true)
        model.packToOpen = nil
        learner.isMuted = false
        model.show(.listen)
        try await save(window, "\(prefix)-listen")
        // The first tone for each of up to four syllables.
        for _ in 0..<4 { press("1", in: window) }
        try await save(window, "\(prefix)-listen-answer")
        learner.isMuted = true
        model.show(.chat)
        try await save(window, "\(prefix)-lei")
        account.isSigningIn = true
        try await save(window, "\(prefix)-sign-in", ofSheet: true)
        account.isSigningIn = false
        try await Task.sleep(for: .milliseconds(500))

        for (name, action) in [("settings", #selector(AppDelegate.showSettings)), ("help", #selector(AppDelegate.showHaolyHelp))] {
            NSApp.sendAction(action, to: nil, from: nil)
            try await Task.sleep(for: .milliseconds(600))
            // Not `keyWindow`: there is none while another app is in front.
            guard let panel = NSApp.orderedWindows.first(where: { $0 !== window && $0.isVisible }) else { continue }
            try await save(panel, "\(prefix)-\(name)")
            panel.close()
        }
        if let own = (NSApp.delegate as? AppDelegate)?.windows.open(.packs, from: window, showsSidebar: false).window {
            try await save(own, "\(prefix)-own-window")
            own.close()
        }
        window.makeKeyAndOrderFront(nil)
    }

    private func save(_ window: NSWindow, _ name: String, ofSheet: Bool = false) async throws {
        // Long enough for animations to end.
        try await Task.sleep(for: .milliseconds(900))
        let shown = ofSheet ? window.attachedSheet ?? window : window
        // The frame view, so that the title bar and toolbar are in the picture.
        guard let view = shown.contentView?.superview, let image = view.bitmapImageRepForCachingDisplay(in: view.bounds)
        else { return }
        view.cacheDisplay(in: view.bounds, to: image)
        try image.representation(using: .png, properties: [:])?.write(to: directory.appending(path: "\(name).png"))
    }
}

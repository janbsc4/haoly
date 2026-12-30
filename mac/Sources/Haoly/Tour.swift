import AppKit
import HaolyCore
import SwiftUI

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
        learner.study.startOver()
        model.show(.study(.study))
        // 口 has a picture, and its pack is open from the start.
        model.apply(CardFilter(query: "口"))
        try await save(window, "\(prefix)-question")
        model.reveal()
        try await save(window, "\(prefix)-answer")
        if let card = Measurement.cardView() {
            showMenu(of: card)
            // Test machines reduce motion, which would keep the flight to Mastered out of the film.
            card.alwaysFlips = true
        }
        // The answer that masters the card, on the third day.
        learner.study.change { recallOnTwoDays(&$0, "口") }
        model.choose(.primary)
        try await Task.sleep(for: .seconds(1.2))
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

        let panels = [
            ("settings", #selector(AppDelegate.showSettings)), ("help", #selector(AppDelegate.showHaolyHelp)),
        ]
        for (name, action) in panels {
            NSApp.sendAction(action, to: nil, from: nil)
            try await Task.sleep(for: .milliseconds(600))
            // Not `keyWindow`: there is none while another app is in front.
            guard let panel = NSApp.orderedWindows.first(where: { $0 !== window && $0.isVisible }) else { continue }
            try await save(panel, "\(prefix)-\(name)")
            panel.close()
        }

        model.show(.stats)
        learner.study.startOver()
        try await save(window, "\(prefix)-stats-new")
        learner.study.change { $0 = afterFourMonths() }
        try await save(window, "\(prefix)-stats")
        // All of it without scrolling, as wide as beside the sidebar and in the smallest window.
        let sizes: [(width: CGFloat, height: CGFloat, name: String)] = [
            (820, 1240, "stats-whole"), (HaolyApp.minimumSize.width, 1560, "stats-narrow"),
        ]
        for (width, height, name) in sizes {
            let whole = NSWindow(contentViewController: NSHostingController(rootView: StatsView(model: model)))
            whole.isReleasedWhenClosed = false
            // macOS keeps windows with a title bar as small as the screen.
            whole.styleMask = .borderless
            whole.setContentSize(NSSize(width: width, height: height))
            whole.orderFront(nil)
            try await save(whole, "\(prefix)-\(name)")
            whole.close()
        }
        learner.study.startOver()
        if let own = (NSApp.delegate as? AppDelegate)?.windows.open(.packs, from: window, showsSidebar: false).window {
            try await save(own, "\(prefix)-own-window")
            own.close()
        }
        window.makeKeyAndOrderFront(nil)
    }

    /// Opens the card's menu for the film, and closes it again.
    private func showMenu(of card: StudyCardView) {
        guard let menu = card.makeMenu?() else { return }
        menu.perform(#selector(NSMenu.cancelTracking), with: nil, afterDelay: 1.2, inModes: [.common])
        menu.popUp(positioning: nil, at: NSPoint(x: card.bounds.midX, y: card.bounds.midY), in: card)
    }

    private func recallOnTwoDays(_ state: inout LearnerState, _ word: String) {
        let units = learner.units.filter { $0.card.word.hanzi.text == word }
        for ago in [3, 2] {
            let now = LearnerModel.now - ago * 24 * 60 * 60 * 1000
            var session = StudySession(units: units, state: state, now: now, random: { 0.5 })
            while session.current != nil {
                session.reveal()
                session.choose(.primary, state: &state, now: now)
            }
        }
    }

    /// Someone who has studied most days, for pictures of their progress. The same each time.
    private func afterFourMonths() -> LearnerState {
        var draws = UInt64(7)
        let random: StudyRules.Random = {
            draws = draws &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
            return Double(draws >> 33) / Double(1 << 31)
        }
        let day = 24 * 60 * 60 * 1000
        var state = learner.study.freshState
        for ago in (1...120).reversed() where random() < 0.7 {
            let now = LearnerModel.now - ago * day
            let packs = learner.library.packs.prefix(1 + (120 - ago) / 14)
            packs.forEach { state.openPack($0.id, now: now) }
            var session = StudySession(units: learner.units, state: state, now: now, random: random)
            for _ in 0..<(8 + Int(random() * 14)) {
                session.reveal()
                let remembers = random() < 0.92 - Double(ago) / 300
                let choice: StudySession.Choice = session.isReview
                    ? (remembers ? .primary : .secondary) : !remembers ? .missed : random() < 0.35 ? .secondary : .primary
                session.choose(choice, state: &state, now: now)
            }
        }
        return state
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

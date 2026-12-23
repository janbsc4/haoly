import AppKit
import HaolyCore

/// Saves a picture of every screen, to look at after a change, then quits:
///
///     open -n mac/build/Haoly.app --args -tour /tmp/haoly -muted YES
///
/// It starts from an empty state and saves nothing. The app draws itself, so
/// this needs no permission to record the screen.
final class Tour {
    private let model: StudyModel
    private let account: AccountModel
    private let directory: URL

    init(model: StudyModel, account: AccountModel, directory: URL) {
        self.model = model
        self.account = account
        self.directory = directory
    }

    func run(_ window: NSWindow) async throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        for locale in AppLocale.allCases {
            model.locale = locale
            try await visitEveryScreen(window, locale.rawValue)
        }
        NSApp.terminate(nil)
    }

    private func visitEveryScreen(_ window: NSWindow, _ prefix: String) async throws {
        model.resetStudy()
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
        model.isMuted = false
        model.show(.listen)
        try await save(window, "\(prefix)-listen")
        model.isMuted = true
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

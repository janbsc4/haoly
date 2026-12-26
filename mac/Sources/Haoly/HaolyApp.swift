import AppKit
import HaolyCore
import Network
import SwiftUI

@main
enum HaolyApp {
    /// Large enough for the longest card in either language (checked by `Measurement`).
    static let minimumSize = CGSize(width: 640, height: 732)

    // NSApplication does not keep its delegate alive.
    private static let delegate = AppDelegate()

    static func main() {
        Thread.detachNewThread { _ = Content.library }
        NSApplication.shared.delegate = delegate
        NSApplication.shared.run()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSMenuItemValidation {
    private let learner: Learner
    private let account: AccountModel
    /// Where everything is saved, or nil when nothing should be.
    private let directory: URL?
    private let measurement: Measurement?
    private let tour: Tour?
    private(set) lazy var windows = makeWindows()
    private var settings: NSWindow?
    private var help: NSWindow?
    private var stats: NSWindow?
    private let updater = Updater()
    private let connection = NWPathMonitor()

    override init() {
        let report = UserDefaults.standard.string(forKey: "measure").map { URL(filePath: $0) }
        let pictures = UserDefaults.standard.string(forKey: "tour").map { URL(filePath: $0) }
        let isRealUse = report == nil && pictures == nil
        let directory = isRealUse ? URL.applicationSupportDirectory.appending(path: "Haoly") : nil
        let learner = Learner(
            library: Content.library, directory: directory,
            uid: directory.flatMap(AccountModel.savedAccount)?.uid
        )
        self.directory = directory
        self.learner = learner
        // The pictures show the sign-in sheet and a conversation, from a folder of their own.
        let accounts = pictures == nil ? directory : Tour.folder
        account = AccountModel(
            learner: learner.study, backend: Content.backend,
            place: accounts.map { .init(directory: $0, secrets: SealedSecret(file: $0.appending(path: "sign-in.sealed"))) }
        )
        measurement = report.map { Measurement(library: learner.library, report: $0) }
        tour = pictures.map { [account] in Tour(learner: learner, account: account, directory: $0) }
        super.init()
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        // The brand palette is light only, as on the web.
        NSApp.appearance = NSAppearance(named: .aqua)
        measurement?.start()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // macOS may have brought back the windows of last time by now.
        if windows.isEmpty { windows.open() }
        measurement?.model = windows.front?.model
        if directory != nil {
            watchConnection()
            Task(priority: .utility) {
                // Not while the first card is appearing.
                try? await Task.sleep(for: .seconds(10))
                await Content.update()
                updater.start()
            }
        }
        guard let tour, let main = windows.front else { return }
        Task {
            do {
                try await tour.run(main)
            } catch {
                fatalError("The tour failed: \(error)")
            }
        }
    }

    /// Sends what is waiting as soon as there is a connection again.
    private func watchConnection() {
        guard account.isAvailable else { return }
        connection.pathUpdateHandler = { [account] path in
            guard path.status == .satisfied else { return }
            Task { @MainActor in account.refresh() }
        }
        connection.start(queue: .global(qos: .utility))
    }

    func applicationDidBecomeActive(_ notification: Notification) { account.refresh() }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        // Minimized windows come back by themselves.
        if windows.isEmpty { windows.open() }
        return !hasVisibleWindows
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let menu = NSMenu()
        for screen in Screen.all {
            menu.addItem(MenuAction.item(screen.title(learner.strings)) { [windows] in
                NSApp.activate()
                windows.show(screen)
            })
        }
        menu.addItem(.separator())
        menu.addItem(MenuAction.item(learner.locale.text("Nueva ventana", "New Window")) { [windows] in
            NSApp.activate()
            windows.open()
        })
        return menu
    }

    // MARK: Menu items that work without a window

    /// Without a window no screen is showing.
    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        if item.action == #selector(openScreen) { item.state = .off }
        return true
    }

    @objc func newWindow(_ sender: Any?) { windows.open() }
    @objc func newWindowForTab(_ sender: Any?) { windows.open() }
    @objc func openScreen(_ sender: NSMenuItem) { windows.show(Screen.all[sender.tag]) }
    @objc func openScreenInNewWindow(_ sender: NSMenuItem) { windows.open(Screen.all[sender.tag]) }
    @objc func closeAllWindows(_ sender: Any?) { NSApp.windows.filter(\.isVisible).forEach { $0.performClose(sender) } }

    // MARK: Other windows

    func applicationWillTerminate(_ notification: Notification) {
        learner.study.finishSaving()
    }

    @objc func showSettings(_ sender: Any?) {
        let window = settings ?? panel(SettingsView(model: learner, account: account), styleMask: [.titled, .closable])
        settings = window
        titlePanels()
        window.makeKeyAndOrderFront(nil)
    }

    @objc func checkForUpdates(_ sender: Any?) { updater.check() }

    /// Not `showHelp`: NSApplication has its own, which answers first and only says that there is no help.
    @objc func showHaolyHelp(_ sender: Any?) {
        let window = help ?? panel(HelpView(model: learner), styleMask: [.titled, .closable, .resizable])
        if help == nil {
            window.setContentSize(NSSize(width: 520, height: 640))
            window.center()
        }
        help = window
        titlePanels()
        window.makeKeyAndOrderFront(nil)
    }

    @objc func showStats(_ sender: Any?) {
        let window = stats ?? panel(
            StatsView(model: learner) { [windows] in windows.show(.study(.study)) },
            styleMask: [.titled, .closable, .miniaturizable, .resizable]
        )
        if stats == nil {
            window.setContentSize(NSSize(width: 900, height: 780))
            window.center()
        }
        stats = window
        titlePanels()
        window.makeKeyAndOrderFront(nil)
    }

    /// Again when the language changes, which happens in one of these windows.
    func titlePanels() {
        settings?.title = MainMenu.settingsTitle(learner.locale)
        help?.title = learner.strings.help.title
        stats?.title = learner.strings.stats.title
    }

    /// A measuring run resizes the window, which must not become the learner's size.
    private func makeWindows() -> Windows {
        Windows(learner: learner, account: account, remembers: directory != nil) { [learner, account, directory, tour] in
            let folder = tour == nil ? directory : Tour.folder
            return ChatModel(
                learner: learner.study, account: account, backend: Content.backend, directory: folder,
                guest: .saved, saveGuest: { $0.save() }
            )
        }
    }

    /// Kept after closing, so that it opens again where it was.
    private func panel(_ content: some View, styleMask: NSWindow.StyleMask) -> NSWindow {
        let window = NSWindow(contentViewController: NSHostingController(rootView: content))
        window.styleMask = styleMask
        window.isReleasedWhenClosed = false
        window.titlebarAppearsTransparent = true
        window.backgroundColor = Theme.paper
        window.center()
        return window
    }
}

/// A guest of Léi's on this Mac.
extension ChatGuest {
    fileprivate static var saved: ChatGuest {
        let defaults = UserDefaults.standard
        return ChatGuest(
            id: defaults.string(forKey: "chatGuest").flatMap(UUID.init) ?? UUID(), used: defaults.integer(forKey: "chatGuestUsed")
        )
    }

    fileprivate func save() {
        UserDefaults.standard.set(id.uuidString, forKey: "chatGuest")
        UserDefaults.standard.set(used, forKey: "chatGuestUsed")
    }
}

import AppKit
import HaolyCore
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

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let model: StudyModel
    private let account: AccountModel
    /// Where everything is saved, or nil when nothing should be.
    private let directory: URL?
    private let measurement: Measurement?
    private let tour: Tour?
    private var main: MainWindowController?
    private var settings: NSWindow?
    private var help: NSWindow?
    private let updater = Updater()

    override init() {
        let report = UserDefaults.standard.string(forKey: "measure").map { URL(filePath: $0) }
        let pictures = UserDefaults.standard.string(forKey: "tour").map { URL(filePath: $0) }
        let isRealUse = report == nil && pictures == nil
        let directory = isRealUse ? URL.applicationSupportDirectory.appending(path: "Haoly") : nil
        let model = StudyModel(
            library: Content.library, directory: directory,
            uid: directory.flatMap(AccountModel.savedAccount)?.uid
        )
        self.directory = directory
        self.model = model
        // The pictures show the sign-in sheet and a conversation, from a folder of their own.
        let accounts = pictures == nil ? directory : Tour.folder
        account = AccountModel(study: model, backend: Content.backend, directory: accounts)
        measurement = report.map { Measurement(model: model, report: $0) }
        tour = pictures.map { [account] in Tour(model: model, account: account, directory: $0) }
        super.init()
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        // The brand palette is light only, as on the web.
        NSApp.appearance = NSAppearance(named: .aqua)
        measurement?.start()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // A measuring run resizes the window, which must not become the learner's size.
        let main = MainWindowController(
            model: model, account: account,
            chat: { [model, account, directory, tour] in
                let folder = tour == nil ? directory : Tour.folder
                return ChatModel(app: model, account: account, backend: Content.backend, directory: folder)
            },
            remembersFrame: directory != nil
        )
        main.showWindow(nil)
        self.main = main
        if directory != nil {
            account.start()
            Task(priority: .utility) {
                // Not while the first card is appearing.
                try? await Task.sleep(for: .seconds(10))
                await Content.update()
                updater.start()
            }
        }
        guard let tour, let window = main.window else { return }
        Task {
            do {
                try await tour.run(window)
            } catch {
                fatalError("The tour failed: \(error)")
            }
        }
    }

    func applicationDidBecomeActive(_ notification: Notification) { account.refresh() }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        main?.showWindow(nil)
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        model.finishSaving()
    }

    @objc func showSettings(_ sender: Any?) {
        let window = settings ?? panel(SettingsView(model: model, account: account), styleMask: [.titled, .closable])
        settings = window
        window.title = MainMenu.settingsTitle(model.locale)
        window.makeKeyAndOrderFront(nil)
    }

    @objc func checkForUpdates(_ sender: Any?) { updater.check() }

    /// Not `showHelp`: NSApplication has its own, which answers first and only says that there is no help.
    @objc func showHaolyHelp(_ sender: Any?) {
        let window = help ?? panel(HelpView(model: model), styleMask: [.titled, .closable, .resizable])
        if help == nil {
            window.setContentSize(NSSize(width: 520, height: 640))
            window.center()
        }
        help = window
        window.title = model.strings.help.title
        window.makeKeyAndOrderFront(nil)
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

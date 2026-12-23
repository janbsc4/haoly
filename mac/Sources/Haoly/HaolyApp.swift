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
        NSApplication.shared.delegate = delegate
        NSApplication.shared.run()
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let model: StudyModel
    private let measurement: Measurement?
    private let tour: Tour?
    private var main: MainWindowController?
    private var settings: NSWindow?
    private var help: NSWindow?

    override init() {
        guard let url = Bundle.main.url(forResource: "library", withExtension: "json") else {
            fatalError("library.json is missing: build the app with mac/build.sh")
        }
        do {
            let report = UserDefaults.standard.string(forKey: "measure").map { URL(filePath: $0) }
            let pictures = UserDefaults.standard.string(forKey: "tour").map { URL(filePath: $0) }
            let isRealUse = report == nil && pictures == nil
            let saved = URL.applicationSupportDirectory.appending(path: "Haoly")
            let model = StudyModel(library: try Library(contentsOf: url), directory: isRealUse ? saved : nil)
            self.model = model
            measurement = report.map { Measurement(model: model, report: $0) }
            tour = pictures.map { Tour(model: model, directory: $0) }
        } catch {
            fatalError("library.json could not be read: \(error)")
        }
        super.init()
    }

    func applicationWillFinishLaunching(_ notification: Notification) {
        // The brand palette is light only, as on the web.
        NSApp.appearance = NSAppearance(named: .aqua)
        measurement?.start()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        // A measuring run resizes the window, which must not become the learner's size.
        let main = MainWindowController(model: model, remembersFrame: measurement == nil && tour == nil)
        main.showWindow(nil)
        self.main = main
        guard let tour, let window = main.window else { return }
        Task {
            do {
                try await tour.run(window)
            } catch {
                fatalError("The tour failed: \(error)")
            }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        main?.showWindow(nil)
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        model.finishSaving()
    }

    @objc func showSettings(_ sender: Any?) {
        let window = settings ?? panel(SettingsView(model: model), styleMask: [.titled, .closable])
        settings = window
        window.title = MainMenu.settingsTitle(model.locale)
        window.makeKeyAndOrderFront(nil)
    }

    /// Not `showHelp`: NSApplication has its own, which answers first and only says that there is no help.
    @objc func showHaolyHelp(_ sender: Any?) {
        let window = help ?? panel(HelpView(model: model), styleMask: [.titled, .closable, .resizable])
        help = window
        window.title = model.strings.help.title
        window.makeKeyAndOrderFront(nil)
    }

    /// Kept after closing, so that it opens again where it was.
    private func panel(_ content: some View, styleMask: NSWindow.StyleMask) -> NSWindow {
        let window = NSWindow(contentViewController: NSHostingController(rootView: content))
        window.styleMask = styleMask
        window.isReleasedWhenClosed = false
        window.center()
        return window
    }
}

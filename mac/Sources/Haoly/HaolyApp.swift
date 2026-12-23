import AppKit
import HaolyCore
import SwiftUI

@main
enum HaolyApp {
    /// Large enough for the longest card in either language (checked by `Measurement`).
    static let minimumSize = CGSize(width: 640, height: 680)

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
    private var study: StudyWindowController?
    private var settings: NSWindow?

    override init() {
        guard let url = Bundle.main.url(forResource: "library", withExtension: "json") else {
            fatalError("library.json is missing: build the app with mac/build.sh")
        }
        do {
            let report = UserDefaults.standard.string(forKey: "measure").map { URL(filePath: $0) }
            let saved = URL.applicationSupportDirectory.appending(path: "Haoly")
            let model = StudyModel(library: try Library(contentsOf: url), directory: report == nil ? saved : nil)
            self.model = model
            measurement = report.map { Measurement(model: model, report: $0) }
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
        let study = StudyWindowController(model: model, remembersFrame: measurement == nil)
        study.showWindow(nil)
        self.study = study
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        study?.showWindow(nil)
        return false
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        model.finishSaving()
    }

    @objc func showSettings(_ sender: Any?) {
        let window = settings ?? makeSettings()
        settings = window
        window.title = MainMenu.settingsTitle(model.locale)
        window.makeKeyAndOrderFront(nil)
    }

    private func makeSettings() -> NSWindow {
        let window = NSWindow(contentViewController: NSHostingController(rootView: SettingsView(model: model)))
        window.styleMask = [.titled, .closable]
        window.isReleasedWhenClosed = false
        window.center()
        return window
    }
}

private struct SettingsView: View {
    @Bindable var model: StudyModel

    var body: some View {
        Form {
            Picker(model.strings.language, selection: $model.locale) {
                Text("Español").tag(AppLocale.es)
                Text("English").tag(AppLocale.en)
            }
            Toggle(model.strings.promptPinyin, isOn: $model.showsPromptPinyin)
        }
        .formStyle(.grouped)
        .frame(width: 380)
    }
}

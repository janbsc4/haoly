import AppKit
import HaolyCore
import SwiftUI

@main
struct HaolyApp: App {
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate

    /// Large enough for the longest card in either language (checked by `Measurement`).
    static let minimumSize = CGSize(width: 640, height: 680)

    var body: some Scene {
        let model = delegate.model
        Window("Haoly", id: "study") {
            StudyView(model: model)
                .frame(minWidth: Self.minimumSize.width, minHeight: Self.minimumSize.height)
        }
        .defaultSize(width: 820, height: 860)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button(model.strings.summaryRestart) { model.startSession() }.keyboardShortcut("n")
            }
        }
        Settings { SettingsView(model: model) }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    let model: StudyModel
    private let measurement: Measurement?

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

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        model.finishSaving()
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

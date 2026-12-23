import AppKit
import HaolyCore

/// The menu bar. Actions without a target go to whoever answers them: the
/// window, its controller or the app delegate.
enum MainMenu {
    static func make(_ strings: Strings, locale: AppLocale) -> NSMenu {
        let text = { (es: String, en: String) in locale == .es ? es : en }

        let app = NSMenu()
        app.addItem(withTitle: text("Acerca de Haoly", "About Haoly"),
                    action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: settingsTitle(locale) + "…", action: #selector(AppDelegate.showSettings), keyEquivalent: ",")
        app.addItem(.separator())
        app.addItem(withTitle: text("Ocultar Haoly", "Hide Haoly"),
                    action: #selector(NSApplication.hide), keyEquivalent: "h")
        app.addItem(withTitle: text("Ocultar otros", "Hide Others"),
                    action: #selector(NSApplication.hideOtherApplications), keyEquivalent: "h")
            .keyEquivalentModifierMask = [.command, .option]
        app.addItem(withTitle: text("Mostrar todo", "Show All"),
                    action: #selector(NSApplication.unhideAllApplications), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: text("Salir de Haoly", "Quit Haoly"),
                    action: #selector(NSApplication.terminate), keyEquivalent: "q")

        let study = NSMenu(title: strings.study)
        study.addItem(withTitle: strings.summaryRestart,
                      action: #selector(StudyWindowController.restartSession), keyEquivalent: "n")

        let window = NSMenu(title: text("Ventana", "Window"))
        window.addItem(withTitle: text("Cerrar", "Close"),
                       action: #selector(NSWindow.performClose), keyEquivalent: "w")
        window.addItem(withTitle: text("Minimizar", "Minimize"),
                       action: #selector(NSWindow.performMiniaturize), keyEquivalent: "m")
        window.addItem(withTitle: text("Zoom", "Zoom"), action: #selector(NSWindow.performZoom), keyEquivalent: "")
        window.addItem(withTitle: text("Pantalla completa", "Full Screen"),
                       action: #selector(NSWindow.toggleFullScreen), keyEquivalent: "f")
            .keyEquivalentModifierMask = [.command, .control]
        NSApp.windowsMenu = window

        let bar = NSMenu()
        for menu in [app, study, window] {
            let item = NSMenuItem(title: menu.title, action: nil, keyEquivalent: "")
            item.submenu = menu
            bar.addItem(item)
        }
        return bar
    }

    static func settingsTitle(_ locale: AppLocale) -> String {
        locale == .es ? "Ajustes" : "Settings"
    }
}

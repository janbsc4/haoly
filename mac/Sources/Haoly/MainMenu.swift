import AppKit
import HaolyCore

/// The menu bar. Actions without a target go to whoever answers them: the
/// window, its controller or the app delegate.
enum MainMenu {
    static func make(_ strings: Strings, locale: AppLocale) -> NSMenu {
        let text = locale.text
        let window = windowMenu(text)
        NSApp.windowsMenu = window
        let help = NSMenu(title: text("Ayuda", "Help"))
        help.addItem(withTitle: strings.help.title, action: #selector(AppDelegate.showHaolyHelp), keyEquivalent: "?")
        NSApp.helpMenu = help

        let bar = NSMenu()
        for menu in [appMenu(text, locale), editMenu(strings, text), goMenu(strings, text), window, help] {
            let item = NSMenuItem(title: menu.title, action: nil, keyEquivalent: "")
            item.submenu = menu
            bar.addItem(item)
        }
        return bar
    }

    static func settingsTitle(_ locale: AppLocale) -> String { locale.text("Ajustes", "Settings") }

    private typealias Text = (_ es: String, _ en: String) -> String

    private static func appMenu(_ text: Text, _ locale: AppLocale) -> NSMenu {
        let menu = NSMenu()
        menu.addItem(withTitle: text("Acerca de Haoly", "About Haoly"),
                     action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        if Updater.isAvailable {
            menu.addItem(withTitle: text("Buscar actualizaciones…", "Check for Updates…"),
                         action: #selector(AppDelegate.checkForUpdates), keyEquivalent: "")
        }
        menu.addItem(.separator())
        menu.addItem(withTitle: settingsTitle(locale) + "…", action: #selector(AppDelegate.showSettings), keyEquivalent: ",")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Ocultar Haoly", "Hide Haoly"),
                     action: #selector(NSApplication.hide), keyEquivalent: "h")
        menu.addItem(withTitle: text("Ocultar otros", "Hide Others"),
                     action: #selector(NSApplication.hideOtherApplications), keyEquivalent: "h")
            .keyEquivalentModifierMask = [.command, .option]
        menu.addItem(withTitle: text("Mostrar todo", "Show All"),
                     action: #selector(NSApplication.unhideAllApplications), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Salir de Haoly", "Quit Haoly"),
                     action: #selector(NSApplication.terminate), keyEquivalent: "q")
        return menu
    }

    private static func editMenu(_ strings: Strings, _ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Edición", "Edit"))
        menu.addItem(withTitle: text("Deshacer", "Undo"), action: Selector(("undo:")), keyEquivalent: "z")
        menu.addItem(withTitle: text("Rehacer", "Redo"), action: Selector(("redo:")), keyEquivalent: "Z")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Cortar", "Cut"), action: #selector(NSText.cut), keyEquivalent: "x")
        menu.addItem(withTitle: text("Copiar", "Copy"), action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        menu.addItem(withTitle: text("Pegar", "Paste"), action: #selector(NSText.paste), keyEquivalent: "v")
        menu.addItem(withTitle: text("Seleccionar todo", "Select All"),
                     action: #selector(NSText.selectAll), keyEquivalent: "a")
        menu.addItem(.separator())
        menu.addItem(withTitle: strings.search.trigger,
                     action: #selector(MainWindowController.beginSearch), keyEquivalent: "f")
        return menu
    }

    private static func goMenu(_ strings: Strings, _ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Ir", "Go"))
        for (index, screen) in Screen.all.enumerated() {
            menu.addItem(withTitle: screen.title(strings),
                         action: #selector(MainWindowController.openScreen), keyEquivalent: String(index + 1)).tag = index
        }
        menu.addItem(.separator())
        menu.addItem(withTitle: strings.summary.restarts[.study],
                     action: #selector(MainWindowController.restartSession), keyEquivalent: "n")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Mostrar u ocultar barra lateral", "Toggle Sidebar"),
                     action: #selector(NSSplitViewController.toggleSidebar), keyEquivalent: "s")
            .keyEquivalentModifierMask = [.command, .control]
        return menu
    }

    private static func windowMenu(_ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Ventana", "Window"))
        menu.addItem(withTitle: text("Cerrar", "Close"),
                     action: #selector(NSWindow.performClose), keyEquivalent: "w")
        menu.addItem(withTitle: text("Minimizar", "Minimize"),
                     action: #selector(NSWindow.performMiniaturize), keyEquivalent: "m")
        menu.addItem(withTitle: text("Zoom", "Zoom"), action: #selector(NSWindow.performZoom), keyEquivalent: "")
        menu.addItem(withTitle: text("Pantalla completa", "Full Screen"),
                     action: #selector(NSWindow.toggleFullScreen), keyEquivalent: "f")
            .keyEquivalentModifierMask = [.command, .control]
        return menu
    }
}

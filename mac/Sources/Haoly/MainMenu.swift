import AppKit
import HaolyCore

/// The menu bar. Actions without a target go to whoever answers them: the
/// window, its controller or the app delegate.
enum MainMenu {
    private static var shown: NSMenu?

    /// A new language only changes the titles: macOS adds its own items, such as those
    /// for tabs, once.
    static func show(_ strings: Strings, locale: AppLocale) {
        let bar = make(strings, locale: locale)
        // Not whether there is a menu bar: macOS starts with one of its own.
        if let shown {
            translate(shown, like: bar)
            return
        }
        shown = bar
        NSApp.servicesMenu = bar.items.first?.submenu?.items.first { $0.submenu != nil }?.submenu
        NSApp.windowsMenu = bar.items.dropLast().last?.submenu
        NSApp.helpMenu = bar.items.last?.submenu
        NSApp.mainMenu = bar
    }

    private static func translate(_ menu: NSMenu, like new: NSMenu) {
        menu.title = new.title
        for item in new.items where !item.isSeparatorItem {
            let shown = menu.items.first {
                $0.tag == item.tag && $0.action == item.action && $0.isAlternate == item.isAlternate
                    && ($0.submenu == nil) == (item.submenu == nil)
            }
            shown?.title = item.title
            if let submenu = shown?.submenu, let new = item.submenu { translate(submenu, like: new) }
        }
    }

    private static func make(_ strings: Strings, locale: AppLocale) -> NSMenu {
        let text = locale.text
        let help = NSMenu(title: text("Ayuda", "Help"))
        help.addItem(withTitle: strings.help.title, action: #selector(AppDelegate.showHaolyHelp), keyEquivalent: "?")

        let bar = NSMenu()
        for menu in [
            appMenu(text, locale), fileMenu(text), editMenu(strings, text), viewMenu(strings, text),
            cardMenu(strings, text), goMenu(strings, text), windowMenu(text), help,
        ] {
            let item = NSMenuItem(title: menu.title, action: nil, keyEquivalent: "")
            item.tag = bar.items.count
            item.submenu = menu
            bar.addItem(item)
        }
        return bar
    }

    /// What there is to do with the study card, for a right click and for the button in the toolbar.
    static func fillCardMenu(_ menu: NSMenu, _ model: StudyModel) {
        let (strings, text) = (model.strings, model.locale.text)
        menu.removeAllItems()
        if let reference = model.cardReference { menu.addItem(.sectionHeader(title: reference)) }
        if let word = model.chineseOnShow {
            menu.addItem(withTitle: text("Consultar «\(word)»", "Look Up “\(word)”"),
                         action: #selector(MainWindowController.lookUpWord), keyEquivalent: "")
            menu.addItem(withTitle: strings.speak, action: #selector(MainWindowController.speakWord), keyEquivalent: "")
            menu.addItem(withTitle: text("Copiar", "Copy"),
                         action: #selector(MainWindowController.copy(_:)), keyEquivalent: "")
            menu.addItem(.separator())
        }
        menu.addItem(withTitle: strings.favoriteAdd,
                     action: #selector(MainWindowController.toggleFavorite), keyEquivalent: "")
        if model.offers(.secondary) {
            menu.addItem(withTitle: model.title(of: .secondary),
                         action: #selector(MainWindowController.chooseSecondary), keyEquivalent: "")
        }
        if model.session.offersSkip {
            menu.addItem(withTitle: strings.skip, action: #selector(MainWindowController.skipCard), keyEquivalent: "")
        }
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
        let services = NSMenu(title: text("Servicios", "Services"))
        menu.addItem(withTitle: services.title, action: nil, keyEquivalent: "").submenu = services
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

    private static func fileMenu(_ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Archivo", "File"))
        menu.addItem(withTitle: text("Nueva ventana", "New Window"),
                     action: #selector(MainWindowController.newWindow), keyEquivalent: "n")
        menu.addItem(withTitle: text("Nueva pestaña", "New Tab"),
                     action: #selector(NSResponder.newWindowForTab), keyEquivalent: "t")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Cerrar", "Close"),
                     action: #selector(NSWindow.performClose), keyEquivalent: "w")
        addAlternate(to: menu, withTitle: text("Cerrar todas", "Close All"),
                     action: #selector(AppDelegate.closeAllWindows), keyEquivalent: "w")
        return menu
    }

    /// Takes the place of the item before it while Option is down.
    @discardableResult
    private static func addAlternate(
        to menu: NSMenu, withTitle title: String, action: Selector, keyEquivalent: String
    ) -> NSMenuItem {
        let item = menu.addItem(withTitle: title, action: action, keyEquivalent: keyEquivalent)
        item.keyEquivalentModifierMask = [.command, .option]
        item.isAlternate = true
        return item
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

    private static func viewMenu(_ strings: Strings, _ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Visualización", "View"))
        menu.addItem(withTitle: strings.promptPinyin,
                     action: #selector(MainWindowController.togglePromptPinyin), keyEquivalent: "p")
            .keyEquivalentModifierMask = [.command, .option]
        menu.addItem(withTitle: strings.voice.mute,
                     action: #selector(MainWindowController.toggleMute), keyEquivalent: "m")
            .keyEquivalentModifierMask = [.command, .shift]
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Mostrar u ocultar barra lateral", "Toggle Sidebar"),
                     action: #selector(NSSplitViewController.toggleSidebar), keyEquivalent: "s")
            .keyEquivalentModifierMask = [.command, .control]
        menu.addItem(withTitle: text("Mostrar barra de herramientas", "Show Toolbar"),
                     action: #selector(NSWindow.toggleToolbarShown), keyEquivalent: "t")
            .keyEquivalentModifierMask = [.command, .option]
        menu.addItem(withTitle: text("Personalizar barra de herramientas…", "Customize Toolbar…"),
                     action: #selector(NSWindow.runToolbarCustomizationPalette), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Pantalla completa", "Enter Full Screen"),
                     action: #selector(NSWindow.toggleFullScreen), keyEquivalent: "f")
            .keyEquivalentModifierMask = [.command, .control]
        return menu
    }

    /// The keys without Command, such as Space, stay on the buttons: in a menu they
    /// would also act while the learner types.
    private static func cardMenu(_ strings: Strings, _ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Tarjeta", "Card"))
        let decisions = strings.decisions
        menu.addItem(withTitle: strings.reveal, action: #selector(MainWindowController.revealAnswer), keyEquivalent: "")
        menu.addItem(withTitle: strings.skip, action: #selector(MainWindowController.skipCard), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: decisions.missed, action: #selector(MainWindowController.chooseMissed), keyEquivalent: "")
        menu.addItem(withTitle: decisions.recalled, action: #selector(MainWindowController.choosePrimary), keyEquivalent: "")
        menu.addItem(withTitle: decisions.alreadyKnown,
                     action: #selector(MainWindowController.chooseSecondary), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: strings.favoriteAdd,
                     action: #selector(MainWindowController.toggleFavorite), keyEquivalent: "d")
        menu.addItem(withTitle: strings.speak, action: #selector(MainWindowController.speakWord), keyEquivalent: "l")
        menu.addItem(withTitle: text("Consultar en el diccionario", "Look Up in Dictionary"),
                     action: #selector(MainWindowController.lookUpWord), keyEquivalent: "d")
            .keyEquivalentModifierMask = [.command, .control]
        menu.addItem(.separator())
        menu.addItem(withTitle: strings.summary.restarts[.study],
                     action: #selector(MainWindowController.restartSession), keyEquivalent: "r")
        return menu
    }

    private static func goMenu(_ strings: Strings, _ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Ir", "Go"))
        for (index, screen) in Screen.all.enumerated() {
            let title = screen.title(strings)
            menu.addItem(withTitle: title,
                         action: #selector(MainWindowController.openScreen), keyEquivalent: String(index + 1)).tag = index
            addAlternate(to: menu, withTitle: text("\(title) en una ventana nueva", "\(title) in New Window"),
                         action: #selector(MainWindowController.openScreenInNewWindow),
                         keyEquivalent: String(index + 1)).tag = index
        }
        return menu
    }

    /// macOS adds the items for arranging windows and tabs, and the open windows.
    private static func windowMenu(_ text: Text) -> NSMenu {
        let menu = NSMenu(title: text("Ventana", "Window"))
        menu.addItem(withTitle: text("Minimizar", "Minimize"),
                     action: #selector(NSWindow.performMiniaturize), keyEquivalent: "m")
        menu.addItem(withTitle: text("Zoom", "Zoom"), action: #selector(NSWindow.performZoom), keyEquivalent: "")
        menu.addItem(.separator())
        menu.addItem(withTitle: text("Traer todo al frente", "Bring All to Front"),
                     action: #selector(NSApplication.arrangeInFront), keyEquivalent: "")
        return menu
    }
}

/// Lets a menu item run a closure. The item keeps it alive.
final class MenuAction: NSObject {
    private let perform: () -> Void

    private init(_ perform: @escaping () -> Void) { self.perform = perform }

    static func item(_ title: String, perform: @escaping () -> Void) -> NSMenuItem {
        let action = MenuAction(perform)
        let item = NSMenuItem(title: title, action: #selector(run), keyEquivalent: "")
        item.target = action
        item.representedObject = action
        return item
    }

    @objc private func run() { perform() }
}

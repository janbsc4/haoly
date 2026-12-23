import AppKit
import HaolyCore
import Observation
import SwiftUI

/// The main window: the sidebar, the toolbar, and the one place that turns the
/// model's state into what is on screen.
///
/// The study screen is AppKit because SwiftUI spent most of a frame budget
/// updating the buttons and toolbar around the card on every reveal. The other
/// screens are SwiftUI, built when they open and dropped when they close.
final class MainWindowController: NSWindowController, NSToolbarDelegate, NSMenuDelegate, NSSearchFieldDelegate {
    private let model: StudyModel
    private let account: AccountModel
    private let makeChat: () -> ChatModel
    private lazy var chat = makeChat()
    private let sidebar = SidebarViewController()
    private let content = ContentViewController()
    private let studyScreen: StudyScreenView
    private let muteItem = NSToolbarItem(itemIdentifier: .init("mute"))
    private let favoriteItem = NSToolbarItem(itemIdentifier: .init("favorite"))
    private let filterItem = NSMenuToolbarItem(itemIdentifier: .init("filter"))
    private let searchItem = NSSearchToolbarItem(itemIdentifier: .init("search"))

    private var shownScreen: Screen?
    private var shownPresentation: Int?
    private var shownLocale: AppLocale?
    private var shownSymbols: [NSToolbarItem.Identifier: String] = [:]
    private var preparation: Task<Void, Never>?
    private var signInSheet: NSWindow?

    init(model: StudyModel, account: AccountModel, chat: @escaping () -> ChatModel, remembersFrame: Bool) {
        self.model = model
        self.account = account
        makeChat = chat
        studyScreen = StudyScreenView(model: model)
        // Leaves room for the menu bar and the Dock on small screens.
        let available = (NSScreen.main?.visibleFrame.height ?? 900) - 20
        let height = max(HaolyApp.minimumSize.height, min(900, available))
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1020, height: height),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered, defer: false
        )
        window.titlebarAppearsTransparent = true
        window.backgroundColor = Theme.paper
        window.tabbingMode = .disallowed

        let split = NSSplitViewController()
        let sidebarItem = NSSplitViewItem(sidebarWithViewController: sidebar)
        sidebarItem.minimumThickness = 190
        sidebarItem.maximumThickness = 260
        let contentItem = NSSplitViewItem(viewController: content)
        contentItem.minimumThickness = HaolyApp.minimumSize.width
        split.addSplitViewItem(sidebarItem)
        split.addSplitViewItem(contentItem)
        window.contentViewController = split
        // Taking a content view controller shrinks the window to fit it.
        window.setContentSize(NSSize(width: 1020, height: height))
        window.contentMinSize = HaolyApp.minimumSize
        window.center()
        super.init(window: window)
        if remembersFrame {
            window.setFrameAutosaveName("main")
            split.splitView.autosaveName = "main"
        }

        sidebar.onSelect = { [weak self] in self?.model.show($0) }
        sidebar.onAccount = { [weak self] in
            guard let self else { return }
            if account.account == nil || account.mustSignInAgain {
                account.isSigningIn = true
            } else {
                NSApp.sendAction(#selector(AppDelegate.showSettings), to: nil, from: self)
            }
        }
        studyScreen.card.onSearch = { [weak self] in self?.beginSearch(nil) }
        muteItem.action = #selector(toggleMute)
        favoriteItem.action = #selector(toggleFavorite)
        for item in [muteItem, favoriteItem] {
            item.target = self
            item.isBordered = true
        }
        filterItem.menu = NSMenu()
        filterItem.menu.delegate = self
        searchItem.searchField.delegate = self
        searchItem.searchField.target = self
        searchItem.searchField.action = #selector(searchChanged)
        searchItem.preferredWidthForSearchField = 180
        let toolbar = NSToolbar(identifier: "main")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        window.toolbar = toolbar

        render()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    // MARK: Rendering

    /// Shows the current state, then again after each change to anything it read.
    private func render() {
        withObservationTracking {
            showCurrentState()
        } onChange: { [weak self] in
            Task { @MainActor [weak self] in self?.render() }
        }
    }

    private func showCurrentState() {
        let strings = model.strings
        let isNewLocale = shownLocale != model.locale
        if isNewLocale {
            shownLocale = model.locale
            NSApp.mainMenu = MainMenu.make(strings, locale: model.locale)
            searchItem.searchField.placeholderString = strings.search.placeholder
            searchItem.label = strings.search.trigger
        }
        sidebar.show(model.screen, counts: model.counts, strings: strings)
        showAccount(strings.account)
        if shownScreen != model.screen || isNewLocale {
            showScreen(model.screen, strings: strings)
            shownScreen = model.screen
        }
        showToolbar(strings)

        studyScreen.show(model.content, session: model.session, savingFailed: model.savingFailed)
        if shownPresentation != model.presentation {
            shownPresentation = model.presentation
            prepareNextCard()
        }
    }

    private func showAccount(_ copy: AccountStrings) {
        if account.isAvailable {
            let status = account.mustSignInAgain ? copy.sync.error : account.engine.map { copy.sync[$0.status] }
            sidebar.showAccount(account.account?.email ?? copy.signInButton, status: status ?? copy.sync.local)
        }
        guard account.isSigningIn != (signInSheet != nil) else { return }
        if let sheet = signInSheet {
            signInSheet = nil
            window?.endSheet(sheet)
        } else {
            let sheet = NSWindow(contentViewController: NSHostingController(rootView: SignInView(study: model, model: account)))
            signInSheet = sheet
            window?.makeKeyAndOrderFront(nil)
            window?.beginSheet(sheet)
        }
    }

    private func showScreen(_ screen: Screen, strings: Strings) {
        window?.title = screen.title(strings)
        switch screen {
        case .study:
            content.show(studyScreen)
            window?.makeFirstResponder(studyScreen.card)
        case .packs, .listen, .chat:
            guard shownScreen != screen else { return }
            let view = switch screen {
            case .packs: hosting(PacksView(model: model))
            case .listen: hosting(ListenView(app: model))
            default: hosting(ChatView(model: chat))
            }
            content.show(view)
            window?.makeFirstResponder(view)
        }
    }

    private func showToolbar(_ strings: Strings) {
        show(
            model.isMuted ? strings.voice.unmute : strings.voice.mute,
            model.isMuted ? "speaker.slash" : "speaker.wave.2", on: muteItem
        )
        let isFavorite = model.session.current.map { model.state.isFavorite($0.card) } ?? false
        show(
            isFavorite ? strings.favoriteRemove : strings.favoriteAdd,
            isFavorite ? "star.fill" : "star", on: favoriteItem
        )
        let isNarrowed = model.filter.topic != nil || model.filter.kind != nil
        show(
            strings.filters.title,
            isNarrowed ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease", on: filterItem
        )
        let studies = if case .study = model.screen { true } else { false }
        hide(favoriteItem, !studies || model.session.current == nil)
        hide(filterItem, !studies)
        hide(searchItem, !studies)
        if model.filter.query.isEmpty, !searchItem.searchField.stringValue.isEmpty, !isSearching {
            searchItem.searchField.stringValue = ""
        }
    }

    /// Lays out and draws the next card while the learner reads this one, so
    /// moving on only has to swap them.
    private func prepareNextCard() {
        preparation?.cancel()
        preparation = Task { [weak self] in
            // Once the current card has finished appearing, and before anyone could have read it.
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled, let self, let next = model.upcomingContent else { return }
            await studyScreen.card.prepare(next)
        }
    }

    /// Toolbar items redo their layout on every assignment, even of the same value.
    private func show(_ label: String, _ symbol: String, on item: NSToolbarItem) {
        guard item.label != label || shownSymbols[item.itemIdentifier] != symbol else { return }
        shownSymbols[item.itemIdentifier] = symbol
        item.label = label
        item.toolTip = label
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
    }

    private func hide(_ item: NSToolbarItem, _ isHidden: Bool) {
        if item.isHidden != isHidden { item.isHidden = isHidden }
    }

    // MARK: Actions

    @objc func openScreen(_ sender: NSMenuItem) { model.show(Screen.all[sender.tag]) }
    @objc func restartSession(_ sender: Any?) { model.restartSession() }
    @objc private func toggleMute(_ sender: Any?) { model.isMuted.toggle() }
    @objc private func toggleFavorite(_ sender: Any?) { model.toggleFavorite() }

    // MARK: Search and filters

    private var isSearching: Bool { searchItem.searchField.currentEditor() != nil }

    @objc func beginSearch(_ sender: Any?) {
        if case .study = model.screen {} else { model.show(.study(model.session.view)) }
        searchItem.beginSearchInteraction()
    }

    /// Sent a moment after the typing pauses, and when the field is cleared.
    @objc private func searchChanged(_ sender: NSSearchField) {
        var filter = model.filter
        filter.query = sender.stringValue
        model.apply(filter)
    }

    /// Return goes to the cards that were found.
    func control(_ control: NSControl, textView: NSTextView, doCommandBy command: Selector) -> Bool {
        guard command == #selector(NSResponder.insertNewline) else { return false }
        searchChanged(searchItem.searchField)
        window?.makeFirstResponder(studyScreen.card)
        return true
    }

    /// Fills the filter menu each time it opens.
    func menuNeedsUpdate(_ menu: NSMenu) {
        let strings = model.strings.filters
        let filter = model.filter
        menu.removeAllItems()

        func add(_ title: String, isOn: Bool, to menu: NSMenu, _ change: @escaping (inout CardFilter) -> Void) {
            let item = MenuAction.item(title) { [model] in
                var filter = model.filter
                change(&filter)
                model.apply(filter)
            }
            item.state = isOn ? .on : .off
            menu.addItem(item)
        }

        menu.addItem(.sectionHeader(title: strings.kind))
        add(strings.allKinds, isOn: filter.kind == nil, to: menu) { $0.kind = nil }
        for kind in CardKind.allCases {
            add(strings.label(kind), isOn: filter.kind == kind, to: menu) { $0.kind = kind }
        }
        menu.addItem(.sectionHeader(title: strings.topic))
        add(strings.allTopics, isOn: filter.topic == nil, to: menu) { $0.topic = nil }
        for topic in strings.topics {
            add(topic.label, isOn: filter.topic == topic.id, to: menu) { $0.topic = topic.id }
        }
        guard filter.isActive else { return }
        menu.addItem(.separator())
        menu.addItem(MenuAction.item(strings.clear) { [model] in model.apply(CardFilter()) })
    }

    // MARK: Toolbar

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [
            .toggleSidebar, .sidebarTrackingSeparator, .flexibleSpace, muteItem.itemIdentifier,
            favoriteItem.itemIdentifier, filterItem.itemIdentifier, searchItem.itemIdentifier,
        ]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbar(
        _ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        [muteItem, favoriteItem, filterItem, searchItem].first { $0.itemIdentifier == identifier }
    }
}

extension Screen {
    func title(_ strings: Strings) -> String {
        switch self {
        case .study(let view): strings.views[view]
        case .packs: strings.packs.button
        case .listen: strings.listening.title
        case .chat: "Léi"
        }
    }

    var symbol: String {
        switch self {
        case .study(.study): "rectangle.on.rectangle.angled"
        case .study(.mastered): "checkmark.seal"
        case .study(.favorites): "star"
        case .packs: "envelope"
        case .listen: "ear"
        case .chat: "bubble.left.and.bubble.right"
        }
    }
}

/// Lets a menu item run a closure. The item keeps it alive.
private final class MenuAction: NSObject {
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

/// The part beside the sidebar. Shows one view at a time, below the toolbar.
private final class ContentViewController: NSViewController {
    override func loadView() { view = NSView() }

    func show(_ screen: NSView) {
        guard screen.superview !== view else { return }
        view.subviews.forEach { $0.removeFromSuperview() }
        screen.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(screen)
        NSLayoutConstraint.activate([
            screen.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            screen.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            screen.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            screen.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])
    }
}

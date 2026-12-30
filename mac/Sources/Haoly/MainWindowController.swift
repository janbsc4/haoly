import AppKit
import HaolyCore
import Observation
import SwiftUI

/// A main window: the sidebar, the toolbar, and the one place that turns the
/// model's state into what is on screen. There can be several, in tabs too.
///
/// The study screen is AppKit because SwiftUI spent most of a frame budget
/// updating the buttons and toolbar around the card on every reveal. The other
/// screens are SwiftUI, built when they open and dropped when they close.
final class MainWindowController: NSWindowController, NSWindowDelegate, NSToolbarDelegate, NSMenuDelegate,
    NSMenuItemValidation, NSSearchFieldDelegate {
    let model: StudyModel
    private let account: AccountModel
    private unowned let windows: Windows
    private let sidebar = SidebarViewController()
    private let sidebarItem: NSSplitViewItem
    private let content = ContentViewController()
    /// Built when it is first shown, which in a window for something else may be never.
    private lazy var studyScreen = makeStudyScreen()
    private let muteItem = NSToolbarItem(itemIdentifier: .init("mute"))
    private let favoriteItem = NSToolbarItem(itemIdentifier: .init("favorite"))
    private let cardItem = NSMenuToolbarItem(itemIdentifier: .init("card"))
    private let filterItem = NSMenuToolbarItem(itemIdentifier: .init("filter"))
    private let searchItem = NSSearchToolbarItem(itemIdentifier: .init("search"))

    private var shownScreen: Screen?
    private var shownPresentation: Int?
    private var shownLocale: AppLocale?
    private var shownSymbols: [NSToolbarItem.Identifier: String] = [:]
    private var preparation: Task<Void, Never>?

    /// `frameName` is for the one window that opens where it was last time.
    init(model: StudyModel, account: AccountModel, windows: Windows, showsSidebar: Bool, frameName: String?) {
        self.model = model
        self.account = account
        self.windows = windows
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
        window.tabbingIdentifier = "main"

        let split = NSSplitViewController()
        sidebarItem = NSSplitViewItem(sidebarWithViewController: sidebar)
        sidebarItem.minimumThickness = 190
        sidebarItem.maximumThickness = 260
        let contentItem = NSSplitViewItem(viewController: content)
        contentItem.minimumThickness = HaolyApp.minimumSize.width
        split.addSplitViewItem(sidebarItem)
        split.addSplitViewItem(contentItem)
        window.contentViewController = split
        // Taking a content view controller shrinks the window to fit it.
        window.setContentSize(NSSize(width: showsSidebar ? 1020 : 800, height: height))
        sidebarItem.isCollapsed = !showsSidebar
        window.contentMinSize = HaolyApp.minimumSize
        window.center()
        super.init(window: window)
        window.delegate = self
        if let frameName {
            window.setFrameAutosaveName(frameName)
            split.splitView.autosaveName = frameName
        }

        sidebar.onSelect = { [weak self] in self?.model.show($0) }
        sidebar.onOpen = { [weak self] in self?.open($0, in: $1, wasJustSelected: $2) }
        sidebar.onAccount = { [weak self] in
            guard let self else { return }
            if account.account == nil || account.mustSignInAgain {
                account.isSigningIn = true
            } else {
                NSApp.sendAction(#selector(AppDelegate.showSettings), to: nil, from: self)
            }
        }
        sidebar.dropOperation = { [weak self] in self?.dropOperation($0, on: $1) ?? [] }
        sidebar.onDrop = { [weak self] in self?.drop($0, on: $1) ?? false }
        muteItem.action = #selector(toggleMute)
        favoriteItem.action = #selector(toggleFavorite)
        for item in [muteItem, favoriteItem] {
            item.target = self
            item.isBordered = true
        }
        for item in [cardItem, filterItem] {
            item.menu = NSMenu()
            item.menu.delegate = self
        }
        cardItem.showsIndicator = false
        searchItem.searchField.delegate = self
        searchItem.searchField.target = self
        searchItem.searchField.action = #selector(searchChanged)
        searchItem.preferredWidthForSearchField = 180
        let toolbar = NSToolbar(identifier: "main")
        toolbar.delegate = self
        toolbar.displayMode = .iconOnly
        toolbar.allowsUserCustomization = true
        toolbar.autosavesConfiguration = windows.remembers
        window.toolbar = toolbar

        render()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    private func makeStudyScreen() -> StudyScreenView {
        let screen = StudyScreenView(model: model)
        screen.card.onSearch = { [weak self] in self?.beginSearch(nil) }
        screen.card.makeMenu = { [model] in
            let menu = NSMenu()
            MainMenu.fillCardMenu(menu, model)
            return menu
        }
        model.onMastery = { [weak self] in self?.celebrateMastery() }
        return screen
    }

    /// Before the next card takes the place of the one that is now mastered.
    private func celebrateMastery() {
        model.learner.playChime()
        let screen = Screen.study(.mastered)
        let row = sidebarItem.isCollapsed ? nil : sidebar.frame(of: screen)
        studyScreen.card.celebrateMastery(to: row)
        if row != nil, !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
            Task {
                try? await Task.sleep(for: MasteryMoment.arrival)
                sidebar.bounce(screen)
            }
        }
        NSAccessibility.post(element: NSApp as Any, notification: .announcementRequested, userInfo: [
            .announcement: model.strings.earnedMastery, .priority: NSAccessibilityPriorityLevel.high.rawValue,
        ])
    }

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
            searchItem.searchField.placeholderString = strings.search.placeholder
            searchItem.label = strings.search.trigger
        }
        sidebar.show(model.screen, counts: model.counts, strings: strings, locale: model.locale)
        showAccount(strings.account)
        if shownScreen != model.screen || isNewLocale {
            showScreen(model.screen, strings: strings)
            shownScreen = model.screen
            window?.invalidateRestorableState()
        }
        showToolbar(strings)

        guard case .study = model.screen else { return }
        studyScreen.show(model.content, session: model.session, savingFailed: model.learner.study.savingFailed)
        if shownPresentation != model.presentation {
            shownPresentation = model.presentation
            prepareNextCard()
        }
    }

    private func showAccount(_ copy: AccountStrings) {
        guard account.isAvailable else { return }
        let status = account.mustSignInAgain ? copy.sync.error : account.engine.map { copy.sync[$0.status] }
        sidebar.showAccount(account.account?.email ?? copy.signInButton, status: status ?? copy.sync.local)
    }

    private func showScreen(_ screen: Screen, strings: Strings) {
        window?.title = screen.title(strings)
        switch screen {
        case .study:
            content.show(studyScreen)
            window?.makeFirstResponder(studyScreen.card)
        case .packs, .listen, .chat, .stats:
            guard shownScreen != screen else { return }
            let view = switch screen {
            case .packs: hosting(PacksView(model: model))
            case .listen: hosting(ListenView(app: model))
            case .stats: hosting(StatsView(model: model))
            default: hosting(ChatView(model: windows.chat, study: model, account: account))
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
        let isFavorite = model.isFavorite
        show(
            isFavorite ? strings.favoriteRemove : strings.favoriteAdd,
            isFavorite ? "star.fill" : "star", on: favoriteItem
        )
        show(strings.cardMenu, "ellipsis", on: cardItem)
        let isNarrowed = model.filter.topic != nil || model.filter.kind != nil
        show(
            strings.filters.title,
            isNarrowed ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease", on: filterItem
        )
        let studies = isStudying
        for item in [favoriteItem, cardItem] { hide(item, !studies || model.session.current == nil) }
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

    // MARK: Windows

    private func open(_ screen: Screen, in place: SidebarViewController.Place, wasJustSelected: Bool = false) {
        if wasJustSelected {
            // This window goes back to what it showed, now that the screen gets its own.
            model.showPrevious()
            showCurrentState()
        }
        windows.open(screen, from: window, asTab: place == .tab, showsSidebar: place == .tab)
    }

    @objc func newWindow(_ sender: Any?) { windows.open(from: window) }

    /// Also what the + button in the tab bar does.
    override func newWindowForTab(_ sender: Any?) { windows.open(from: window, asTab: true) }

    func windowWillReturnUndoManager(_ window: NSWindow) -> UndoManager? { model.undoManager }

    func windowWillClose(_ notification: Notification) {
        preparation?.cancel()
        content.clear()
        // Free for the next window that opens as the only one.
        window?.setFrameAutosaveName("")
        windows.closed(self)
    }

    func window(_ window: NSWindow, willEncodeRestorableState state: NSCoder) {
        state.encode(model.screen.id, forKey: Windows.RestorableState.screen)
        state.encode(sidebarItem.isCollapsed, forKey: Windows.RestorableState.hidesSidebar)
    }

    // MARK: Dropping on the sidebar

    /// The card may come from another window, whose session it then moves on.
    private func dropOperation(_ info: NSDraggingInfo, on screen: Screen) -> NSDragOperation {
        if let card = (info.draggingSource as? StudyCardView)?.draggedCard {
            return switch screen {
            case .study(let view) where card.isCurrent && card.model.canMoveCard(to: view):
                view == .favorites ? .copy : .move
            case .chat where card.chinese != nil && windows.chat.canAsk: .copy
            default: []
            }
        }
        return screen == .study(.study) && sealedPack(info) != nil ? .copy : []
    }

    private func drop(_ info: NSDraggingInfo, on screen: Screen) -> Bool {
        guard !dropOperation(info, on: screen).isEmpty else { return false }
        if let card = (info.draggingSource as? StudyCardView)?.draggedCard {
            if case .study(let view) = screen {
                card.model.moveCard(to: view)
            } else if let word = card.chinese {
                windows.chat.ask(about: word)
                model.show(.chat)
            }
        } else if let pack = sealedPack(info) {
            // Asks first, as a click does: a pack stays open for good.
            model.show(.packs)
            model.packToOpen = pack
        }
        return true
    }

    private func sealedPack(_ info: NSDraggingInfo) -> Pack? {
        guard let id = info.draggingPasteboard.string(forType: .haolyPack), !model.state.openPackIds.contains(id)
        else { return nil }
        return model.library.packs.first { $0.id == id }
    }

    // MARK: Actions

    private var isStudying: Bool { if case .study = model.screen { true } else { false } }

    @objc func openScreen(_ sender: NSMenuItem) { model.show(Screen.all[sender.tag]) }
    @objc func openScreenInNewWindow(_ sender: NSMenuItem) { open(Screen.all[sender.tag], in: .window) }
    @objc func restartSession(_ sender: Any?) { model.restartSession() }
    @objc func revealAnswer(_ sender: Any?) { model.reveal() }
    @objc func chooseMissed(_ sender: Any?) { model.choose(.missed) }
    @objc func choosePrimary(_ sender: Any?) { model.choose(.primary) }
    @objc func chooseSecondary(_ sender: Any?) { model.choose(.secondary) }
    @objc func skipCard(_ sender: Any?) { model.skip() }
    @objc func toggleFavorite(_ sender: Any?) { model.toggleFavorite() }
    @objc func speakWord(_ sender: Any?) { model.speakCurrentCard() }
    @objc func lookUpWord(_ sender: Any?) { studyScreen.card.lookUp() }
    @objc func toggleMute(_ sender: Any?) { model.learner.isMuted.toggle() }
    @objc func togglePromptPinyin(_ sender: Any?) { model.learner.showsPromptPinyin.toggle() }

    /// The card's Chinese. Selected text copies itself before this is asked.
    @objc func copy(_ sender: Any?) {
        guard let word = model.chineseOnShow else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(word, forType: .string)
    }

    func validateMenuItem(_ item: NSMenuItem) -> Bool {
        let session = model.session
        let hasCard = isStudying && session.current != nil
        switch item.action {
        case #selector(openScreen):
            item.state = Screen.all[item.tag] == model.screen ? .on : .off
        case #selector(toggleMute):
            item.state = model.isMuted ? .on : .off
        case #selector(togglePromptPinyin):
            item.state = model.learner.showsPromptPinyin ? .on : .off
        case #selector(toggleFavorite):
            item.title = model.isFavorite ? model.strings.favoriteRemove : model.strings.favoriteAdd
            return hasCard
        case #selector(revealAnswer):
            return hasCard && !session.isRevealed
        case #selector(chooseMissed):
            return hasCard && model.offers(.missed)
        case #selector(choosePrimary):
            item.title = model.title(of: .primary)
            return hasCard && model.offers(.primary)
        case #selector(chooseSecondary):
            item.title = model.title(of: .secondary)
            return hasCard && model.offers(.secondary)
        case #selector(skipCard):
            return hasCard && session.offersSkip
        case #selector(speakWord):
            return isStudying && model.chineseOnShow != nil && !model.isMuted
        case #selector(lookUpWord), #selector(copy(_:)):
            return isStudying && model.chineseOnShow != nil
        case #selector(restartSession):
            return isStudying
        default: break
        }
        return true
    }

    // MARK: Search and filters

    private var isSearching: Bool { searchItem.searchField.currentEditor() != nil }

    @objc func beginSearch(_ sender: Any?) {
        if !isStudying {
            model.show(.study(model.session.view))
            showCurrentState()
        }
        // The learner may have taken it off the toolbar.
        if let toolbar = window?.toolbar, !toolbar.items.contains(searchItem) {
            toolbar.insertItem(withItemIdentifier: searchItem.itemIdentifier, at: toolbar.items.count)
        }
        // An item that was not showing gets its place in the window with the next layout.
        window?.layoutIfNeeded()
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

    /// Fills the menus of the toolbar each time they open.
    func menuNeedsUpdate(_ menu: NSMenu) {
        if menu === cardItem.menu { return MainMenu.fillCardMenu(menu, model) }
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
            favoriteItem.itemIdentifier, cardItem.itemIdentifier, filterItem.itemIdentifier, searchItem.itemIdentifier,
        ]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar) + [.space]
    }

    func toolbar(
        _ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        let item = [muteItem, favoriteItem, cardItem, filterItem, searchItem].first { $0.itemIdentifier == identifier }
        // The customization sheet shows copies.
        return flag ? item : item?.copy() as? NSToolbarItem
    }
}

extension Screen {
    func title(_ strings: Strings) -> String {
        switch self {
        case .study(let view): strings.views[view]
        case .packs: strings.packs.button
        case .listen: strings.listening.title
        case .chat: "Léi"
        case .stats: strings.stats.title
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
        case .stats: "chart.line.uptrend.xyaxis"
        }
    }
}

/// The part beside the sidebar. Shows one view at a time, below the toolbar.
private final class ContentViewController: NSViewController {
    override func loadView() { view = NSView() }

    func clear() { view.subviews.forEach { $0.removeFromSuperview() } }

    func show(_ screen: NSView) {
        guard screen.superview !== view else { return }
        clear()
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

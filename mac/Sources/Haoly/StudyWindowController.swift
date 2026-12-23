import AppKit
import HaolyCore
import Observation

/// The study window: its toolbar, and the one place that turns the model's state
/// into what is on screen.
///
/// The study screen is AppKit because SwiftUI spent most of a frame budget
/// updating the buttons and toolbar around the card on every reveal.
final class StudyWindowController: NSWindowController, NSToolbarDelegate, NSMenuDelegate {
    private let model: StudyModel
    private let screen: StudyScreenView
    private let packsItem = NSMenuToolbarItem(itemIdentifier: .init("packs"))
    private let muteItem = NSToolbarItem(itemIdentifier: .init("mute"))
    private let favoriteItem = NSToolbarItem(itemIdentifier: .init("favorite"))

    private var shownPresentation: Int?
    private var shownLocale: AppLocale?
    private var preparation: Task<Void, Never>?

    init(model: StudyModel, remembersFrame: Bool) {
        self.model = model
        screen = StudyScreenView(model: model)
        // Leaves room for the title bar on small screens.
        let available = (NSScreen.main?.visibleFrame.height ?? 900) - 60
        let height = max(HaolyApp.minimumSize.height, min(860, available))
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 820, height: height),
            styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
        )
        window.title = "Haoly"
        window.titlebarAppearsTransparent = true
        window.backgroundColor = Theme.paper
        window.contentMinSize = HaolyApp.minimumSize
        window.contentView = screen
        window.center()
        super.init(window: window)
        if remembersFrame { window.setFrameAutosaveName("study") }

        packsItem.menu = NSMenu()
        packsItem.menu.delegate = self
        muteItem.action = #selector(toggleMute)
        favoriteItem.action = #selector(toggleFavorite)
        for item in [muteItem, favoriteItem] {
            item.target = self
            item.isBordered = true
        }
        let toolbar = NSToolbar(identifier: "study")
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
        if shownLocale != model.locale {
            shownLocale = model.locale
            NSApp.mainMenu = MainMenu.make(strings, locale: model.locale)
            show(strings.packs, "rectangle.stack", on: packsItem)
        }
        show(
            model.isMuted ? strings.unmute : strings.mute,
            model.isMuted ? "speaker.slash" : "speaker.wave.2", on: muteItem
        )
        let isFavorite = model.session.current.map { model.state.isFavorite($0.card) } ?? false
        show(
            isFavorite ? strings.favoriteRemove : strings.favoriteAdd,
            isFavorite ? "star.fill" : "star", on: favoriteItem
        )
        let isOver = model.session.current == nil
        if favoriteItem.isHidden != isOver { favoriteItem.isHidden = isOver }

        screen.show(model.content, session: model.session, savingFailed: model.savingFailed)
        if shownPresentation != model.presentation {
            shownPresentation = model.presentation
            prepareNextCard()
        }
    }

    /// Lays out and draws the next card while the learner reads this one, so
    /// moving on only has to swap them.
    private func prepareNextCard() {
        preparation?.cancel()
        preparation = Task { [weak self] in
            // After the current card has finished appearing.
            try? await Task.sleep(for: .milliseconds(200))
            guard !Task.isCancelled, let self, let next = model.upcomingContent else { return }
            await screen.card.prepare(next)
        }
    }

    /// Toolbar items redo their layout on every assignment, even of the same value.
    private func show(_ label: String, _ symbol: String, on item: NSToolbarItem) {
        guard item.label != label else { return }
        item.label = label
        item.toolTip = label
        item.image = NSImage(systemSymbolName: symbol, accessibilityDescription: label)
    }

    // MARK: Actions

    @objc func restartSession(_ sender: Any?) { model.startSession() }
    @objc private func toggleMute(_ sender: Any?) { model.isMuted.toggle() }
    @objc private func toggleFavorite(_ sender: Any?) { model.toggleFavorite() }

    @objc private func askToOpenPack(_ sender: NSMenuItem) {
        guard let window, let pack = model.library.packs.first(where: { $0.id == sender.representedObject as? String })
        else { return }
        let alert = NSAlert()
        alert.messageText = pack.confirmTitle[model.locale]
        alert.informativeText = pack.confirmBody[model.locale]
        alert.addButton(withTitle: pack.confirmOpen[model.locale])
        alert.addButton(withTitle: model.strings.cancel)
        alert.beginSheetModal(for: window) { [model] response in
            if response == .alertFirstButtonReturn { model.open(pack) }
        }
    }

    // MARK: Toolbar and pack menu

    func toolbarDefaultItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        [.flexibleSpace, packsItem.itemIdentifier, muteItem.itemIdentifier, favoriteItem.itemIdentifier]
    }

    func toolbarAllowedItemIdentifiers(_ toolbar: NSToolbar) -> [NSToolbarItem.Identifier] {
        toolbarDefaultItemIdentifiers(toolbar)
    }

    func toolbar(
        _ toolbar: NSToolbar, itemForItemIdentifier identifier: NSToolbarItem.Identifier,
        willBeInsertedIntoToolbar flag: Bool
    ) -> NSToolbarItem? {
        [packsItem, muteItem, favoriteItem].first { $0.itemIdentifier == identifier }
    }

    /// Fills the pack menu each time it opens.
    func menuNeedsUpdate(_ menu: NSMenu) {
        let locale = model.locale
        let open = Set(model.state.openPackIds)
        menu.removeAllItems()
        menu.addItem(.sectionHeader(title: model.strings.unopenedPacks))
        for pack in model.library.packs where !open.contains(pack.id) {
            let item = menu.addItem(
                withTitle: "\(pack.title[locale]) (\(pack.unitCount))", action: #selector(askToOpenPack), keyEquivalent: ""
            )
            item.target = self
            item.representedObject = pack.id
        }
        menu.addItem(.sectionHeader(title: model.strings.openedPacks))
        for pack in model.library.packs where open.contains(pack.id) {
            menu.addItem(withTitle: pack.title[locale], action: nil, keyEquivalent: "")
        }
    }
}

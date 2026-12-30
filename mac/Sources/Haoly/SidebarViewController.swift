import AppKit
import HaolyCore

/// The list of screens, with how many cards each study view offers.
final class SidebarViewController: NSViewController, NSTableViewDataSource, NSTableViewDelegate, NSMenuDelegate {
    enum Place { case window, tab }

    var onSelect: ((Screen) -> Void)?
    /// `wasJustSelected` tells that the first click of a double-click had already opened the screen here.
    var onOpen: ((_ screen: Screen, _ place: Place, _ wasJustSelected: Bool) -> Void)?
    var onAccount: (() -> Void)?
    /// What dropping something on a screen would do; nothing when it does not belong there.
    var dropOperation: ((NSDraggingInfo, Screen) -> NSDragOperation)?
    var onDrop: ((NSDraggingInfo, Screen) -> Bool)?

    private let table = NSTableView()
    private let accountButton = AccountButton()
    private var shownLocale = AppLocale.en
    /// When a click last chose another screen.
    private var selectedAt: TimeInterval = 0
    private let rows = Screen.all.map { SidebarRowView($0) }

    override func loadView() {
        table.addTableColumn(NSTableColumn(identifier: .init("screen")))
        table.headerView = nil
        table.style = .sourceList
        table.rowSizeStyle = .default
        table.dataSource = self
        table.delegate = self
        // The card keeps the keyboard, so Space always answers it. The menu has a shortcut for each screen.
        table.refusesFirstResponder = true
        table.target = self
        table.doubleAction = #selector(openClickedRow)
        table.menu = NSMenu()
        table.menu?.delegate = self
        table.registerForDraggedTypes([.haolyCard, .haolyPack])

        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true

        accountButton.isHidden = true
        accountButton.target = self
        accountButton.action = #selector(openAccount)

        view = NSView()
        for part in [scroll, accountButton] {
            part.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(part)
        }
        NSLayoutConstraint.activate([
            scroll.topAnchor.constraint(equalTo: view.topAnchor),
            scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scroll.bottomAnchor.constraint(equalTo: accountButton.topAnchor, constant: -8),
            // As far from the edges as the highlight of a selected row.
            accountButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 10),
            accountButton.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -10),
            accountButton.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -10),
        ])
    }

    @objc private func openAccount() { onAccount?() }

    /// Who is studying, and whether their progress has reached their account.
    func showAccount(_ name: String, status: String) {
        accountButton.show(name, status: status)
        accountButton.isHidden = false
    }

    func show(_ screen: Screen, counts: [StudyView: Int], strings: Strings, locale: AppLocale) {
        loadViewIfNeeded()
        shownLocale = locale
        for row in rows {
            let count: Int? = if case .study(let view) = row.screen { counts[view] } else { nil }
            row.show(row.screen.title(strings), count: count)
        }
        if let index = Screen.all.firstIndex(of: screen), table.selectedRow != index {
            table.selectRowIndexes([index], byExtendingSelection: false)
        }
    }

    /// Where a screen's row is in the window, or nil while the sidebar is not in it.
    func frame(of screen: Screen) -> NSRect? {
        guard let row = rows.first(where: { $0.screen == screen }), row.window != nil else { return nil }
        return row.convert(row.imageView?.frame ?? row.bounds, to: nil)
    }

    /// Draws the eye to a screen that has just received something.
    func bounce(_ screen: Screen) {
        rows.first { $0.screen == screen }?.imageView?.addSymbolEffect(.bounce)
    }

    func numberOfRows(in tableView: NSTableView) -> Int { rows.count }

    func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? { rows[row] }

    func tableViewSelectionDidChange(_ notification: Notification) {
        guard rows.indices.contains(table.selectedRow) else { return }
        selectedAt = NSApp.currentEvent?.timestamp ?? 0
        onSelect?(rows[table.selectedRow].screen)
    }

    // MARK: Dropping cards and packs

    func tableView(
        _ tableView: NSTableView, validateDrop info: any NSDraggingInfo, proposedRow row: Int,
        proposedDropOperation dropOperation: NSTableView.DropOperation
    ) -> NSDragOperation {
        // Near its edge a row counts as the gap beside it, where nothing can go.
        let row = table.row(at: table.convert(info.draggingLocation, from: nil))
        guard rows.indices.contains(row) else { return [] }
        table.setDropRow(row, dropOperation: .on)
        return self.dropOperation?(info, rows[row].screen) ?? []
    }

    func tableView(
        _ tableView: NSTableView, acceptDrop info: any NSDraggingInfo, row: Int,
        dropOperation: NSTableView.DropOperation
    ) -> Bool {
        rows.indices.contains(row) && onDrop?(info, rows[row].screen) ?? false
    }

    // MARK: Windows of their own

    @objc private func openClickedRow() {
        guard let event = NSApp.currentEvent, rows.indices.contains(table.clickedRow) else { return }
        onOpen?(rows[table.clickedRow].screen, .window, event.timestamp - selectedAt < NSEvent.doubleClickInterval)
    }

    func menuNeedsUpdate(_ menu: NSMenu) {
        menu.removeAllItems()
        guard rows.indices.contains(table.clickedRow) else { return }
        let screen = rows[table.clickedRow].screen
        menu.addItem(MenuAction.item(shownLocale.text("Abrir en una ventana nueva", "Open in New Window")) { [weak self] in
            self?.onOpen?(screen, .window, false)
        })
        menu.addItem(MenuAction.item(shownLocale.text("Abrir en una pestaña nueva", "Open in New Tab")) { [weak self] in
            self?.onOpen?(screen, .tab, false)
        })
    }
}

private final class SidebarRowView: NSTableCellView {
    let screen: Screen
    private let title = NSTextField(labelWithString: "")
    private let count = NSTextField(labelWithString: "")

    init(_ screen: Screen) {
        self.screen = screen
        super.init(frame: .zero)
        let image = NSImage(systemSymbolName: screen.symbol, accessibilityDescription: nil) ?? NSImage()
        let icon = NSImageView(image: image)
        icon.contentTintColor = Theme.primary
        // Source lists color and size these two themselves.
        imageView = icon
        textField = title
        title.lineBreakMode = .byTruncatingTail
        count.font = .monospacedDigitSystemFont(ofSize: 11, weight: .regular)
        count.textColor = .secondaryLabelColor
        count.setContentCompressionResistancePriority(.required, for: .horizontal)
        count.setContentHuggingPriority(.required, for: .horizontal)

        for view in [icon, title, count] {
            view.translatesAutoresizingMaskIntoConstraints = false
            addSubview(view)
            view.centerYAnchor.constraint(equalTo: centerYAnchor).isActive = true
        }
        NSLayoutConstraint.activate([
            icon.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 2),
            icon.widthAnchor.constraint(equalToConstant: 20),
            title.leadingAnchor.constraint(equalTo: icon.trailingAnchor, constant: 8),
            count.leadingAnchor.constraint(greaterThanOrEqualTo: title.trailingAnchor, constant: 6),
            count.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -4),
        ])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    func show(_ text: String, count number: Int?) {
        if title.stringValue != text { title.stringValue = text }
        let label = number.map(String.init) ?? ""
        if count.stringValue != label { count.stringValue = label }
    }
}

/// Who is studying, as a row of its own that lights up under the pointer.
private final class AccountButton: NSButton {
    private let name = NSTextField(labelWithString: "")
    private let status = NSTextField(labelWithString: "")

    init() {
        super.init(frame: .zero)
        title = ""
        isBordered = false
        refusesFirstResponder = true
        wantsLayer = true
        layer?.cornerRadius = 10
        layer?.cornerCurve = .continuous

        let image = NSImage(systemSymbolName: "person.crop.circle", accessibilityDescription: nil) ?? NSImage()
        let icon = NSImageView(image: image)
        icon.symbolConfiguration = .init(pointSize: 24, weight: .light)
        icon.contentTintColor = Theme.primary
        icon.setContentHuggingPriority(.required, for: .horizontal)
        for (label, font, color) in [
            (name, NSFont.systemFont(ofSize: 13, weight: .medium), Theme.ink), (status, .systemFont(ofSize: 11), Theme.muted),
        ] {
            label.font = font
            label.textColor = color
            label.lineBreakMode = .byTruncatingTail
            label.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        }

        let words = NSStackView(views: [name, status])
        words.orientation = .vertical
        words.alignment = .leading
        words.spacing = 3
        let row = NSStackView(views: [icon, words])
        row.spacing = 12
        row.translatesAutoresizingMaskIntoConstraints = false
        addSubview(row)
        NSLayoutConstraint.activate([
            row.topAnchor.constraint(equalTo: topAnchor, constant: 10),
            row.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -10),
            row.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 8),
            row.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -8),
        ])
        addTrackingArea(NSTrackingArea(
            rect: .zero, options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect], owner: self
        ))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    func show(_ name: String, status: String) {
        guard self.name.stringValue != name || self.status.stringValue != status else { return }
        self.name.stringValue = name
        self.status.stringValue = status
        toolTip = name
        // VoiceOver reads the cell, not the view.
        cell?.setAccessibilityLabel("\(name), \(status)")
    }

    /// The labels are only drawing; the whole row is the button.
    override func hitTest(_ point: NSPoint) -> NSView? { super.hitTest(point) == nil ? nil : self }

    override func mouseEntered(with event: NSEvent) { layer?.backgroundColor = Theme.ink.withAlphaComponent(0.06).cgColor }
    override func mouseExited(with event: NSEvent) { layer?.backgroundColor = nil }
}

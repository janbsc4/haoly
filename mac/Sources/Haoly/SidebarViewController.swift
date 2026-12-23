import AppKit
import HaolyCore

/// The list of screens, with how many cards each study view offers.
final class SidebarViewController: NSViewController, NSTableViewDataSource, NSTableViewDelegate, NSMenuDelegate {
    enum Place { case window, tab }

    var onSelect: ((Screen) -> Void)?
    /// `wasJustSelected` tells that the first click of a double-click had already opened the screen here.
    var onOpen: ((_ screen: Screen, _ place: Place, _ wasJustSelected: Bool) -> Void)?
    var onAccount: (() -> Void)?

    private let table = NSTableView()
    private let accountButton = NSButton()
    private var shownAccount: [String] = []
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

        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true

        accountButton.isBordered = false
        accountButton.isHidden = true
        accountButton.alignment = .left
        accountButton.imagePosition = .imageLeading
        accountButton.imageHugsTitle = true
        accountButton.image = NSImage(systemSymbolName: "person.crop.circle", accessibilityDescription: nil)?
            .withSymbolConfiguration(.init(pointSize: 20, weight: .regular))
        accountButton.contentTintColor = Theme.primary
        accountButton.refusesFirstResponder = true
        accountButton.target = self
        accountButton.action = #selector(openAccount)
        accountButton.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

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
            accountButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 18),
            accountButton.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor, constant: -14),
            accountButton.bottomAnchor.constraint(equalTo: view.bottomAnchor, constant: -16),
        ])
    }

    @objc private func openAccount() { onAccount?() }

    /// Who is studying, and whether their progress has reached their account.
    func showAccount(_ name: String, status: String) {
        guard shownAccount != [name, status] else { return }
        shownAccount = [name, status]
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineBreakMode = .byTruncatingTail
        let title = NSMutableAttributedString(string: name, attributes: [
            .font: NSFont.systemFont(ofSize: 13, weight: .medium), .foregroundColor: Theme.ink, .paragraphStyle: paragraph,
        ])
        title.append(NSAttributedString(string: "\n\(status)", attributes: [
            .font: NSFont.systemFont(ofSize: 11), .foregroundColor: Theme.muted, .paragraphStyle: paragraph,
        ]))
        accountButton.attributedTitle = title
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

    func numberOfRows(in tableView: NSTableView) -> Int { rows.count }

    func tableView(_ tableView: NSTableView, viewFor column: NSTableColumn?, row: Int) -> NSView? { rows[row] }

    func tableViewSelectionDidChange(_ notification: Notification) {
        guard rows.indices.contains(table.selectedRow) else { return }
        selectedAt = NSApp.currentEvent?.timestamp ?? 0
        onSelect?(rows[table.selectedRow].screen)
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
            title.leadingAnchor.constraint(equalTo: icon.trailingAnchor, constant: 6),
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

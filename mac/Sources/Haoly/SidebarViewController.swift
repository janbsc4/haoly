import AppKit
import HaolyCore

/// The list of screens, with how many cards each study view offers.
final class SidebarViewController: NSViewController, NSTableViewDataSource, NSTableViewDelegate {
    var onSelect: ((Screen) -> Void)?

    private let table = NSTableView()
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

        let scroll = NSScrollView()
        scroll.documentView = table
        scroll.drawsBackground = false
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        view = scroll
    }

    func show(_ screen: Screen, counts: [StudyView: Int], strings: Strings) {
        loadViewIfNeeded()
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
        if rows.indices.contains(table.selectedRow) { onSelect?(rows[table.selectedRow].screen) }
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

import AppKit
import HaolyCore

extension NSPasteboard.PasteboardType {
    static let haolyCard = Self("app.haoly.mac.card")
    static let haolyPack = Self("app.haoly.mac.pack")
}

/// The study card on its way to another screen, or to another app as text.
struct DraggedCard {
    let model: StudyModel
    /// The card's Chinese, unless it would give the answer away.
    let chinese: String?
    private let presentation: Int
    private let title: String

    init?(_ model: StudyModel) {
        guard let card = model.session.current?.card else { return nil }
        self.model = model
        chinese = model.chineseOnShow
        presentation = model.presentation
        title = chinese ?? card.meaning[model.locale].text
    }

    /// False once a key has moved the window on to another card.
    var isCurrent: Bool { model.presentation == presentation }

    /// A small card beside the pointer, so that the sidebar stays in sight.
    func item(at point: NSPoint) -> NSDraggingItem {
        let content = NSPasteboardItem()
        content.setString("", forType: .haolyCard)
        if let chinese { content.setString(chinese, forType: .string) }
        let item = NSDraggingItem(pasteboardWriter: content)
        let image = picture()
        item.setDraggingFrame(NSRect(origin: NSPoint(x: point.x + 12, y: point.y + 8), size: image.size), contents: image)
        return item
    }

    private func picture() -> NSImage {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        paragraph.lineBreakMode = .byTruncatingTail
        let font = chinese == nil ? NSFont.systemFont(ofSize: 15, weight: .semibold) : Theme.hanziFont(26)
        let text = NSAttributedString(
            string: title, attributes: [.font: font, .foregroundColor: Theme.ink, .paragraphStyle: paragraph]
        )
        let line = text.size()
        let size = NSSize(width: min(180, max(72, line.width + 32)).rounded(.up), height: 56)
        return NSImage(size: size, flipped: false) { bounds in
            let shape = NSBezierPath(roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), xRadius: 14, yRadius: 14)
            Theme.surface.setFill()
            shape.fill()
            Theme.border.setStroke()
            shape.stroke()
            text.draw(in: NSRect(
                x: 14, y: (bounds.height - line.height) / 2, width: bounds.width - 28, height: line.height
            ))
            return true
        }
    }
}

extension Pack {
    /// Only this app knows what to do with it.
    var dragged: NSItemProvider {
        let provider = NSItemProvider()
        provider.registerDataRepresentation(
            forTypeIdentifier: NSPasteboard.PasteboardType.haolyPack.rawValue, visibility: .ownProcess
        ) { [id] completion in
            completion(Data(id.utf8), nil)
            return nil
        }
        return provider
    }
}

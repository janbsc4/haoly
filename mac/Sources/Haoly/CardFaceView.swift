import AppKit
import HaolyCore

/// What one card shows. A new `presentation` means a new card, even when the
/// same unit comes back later in the session.
struct CardContent {
    let presentation: Int
    let unit: StudyUnit
    let packTitle: String
    let isReview: Bool
    let locale: AppLocale
    let strings: Strings
    let showsPromptPinyin: Bool
    let isMuted: Bool

    var promptIsChinese: Bool { unit.direction == .hanziToMeaning }
    var canSpeak: Bool { !isMuted && unit.card.kind != .concept }

    func isSameCard(as other: CardContent) -> Bool {
        presentation == other.presentation && unit.key == other.unit.key && isReview == other.isReview
    }

    func looksDifferent(from other: CardContent) -> Bool {
        locale != other.locale || showsPromptPinyin != other.showsPromptPinyin || isMuted != other.isMuted
    }
}

/// One side of the study card. It picks the largest type that fits its size.
final class CardFaceView: NSView {
    enum Side { case front, back }

    let side: Side
    private let speakButton: NSButton
    private(set) var content: CardContent?
    private var laidOutSize = NSSize.zero

    init(side: Side, onSpeak: Selector, target: AnyObject?) {
        self.side = side
        let image = NSImage(systemSymbolName: "speaker.wave.2.fill", accessibilityDescription: nil) ?? NSImage()
        speakButton = NSButton(image: image, target: target, action: onSpeak)
        speakButton.isBordered = false
        speakButton.contentTintColor = Theme.primary
        speakButton.wantsLayer = true
        speakButton.layer?.backgroundColor = Theme.primarySoft.cgColor
        super.init(frame: .zero)
        wantsLayer = true
        layer?.backgroundColor = Theme.surface.cgColor
        layer?.borderColor = Theme.border.cgColor
        layer?.borderWidth = 1
        layer?.cornerRadius = 22
        layer?.cornerCurve = .continuous
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }

    /// Lays out `content` to fill `bounds`, unless that is already done.
    func show(_ content: CardContent, in bounds: NSRect) {
        let isCurrent = self.content.map { $0.isSameCard(as: content) && !$0.looksDifferent(from: content) } ?? false
        self.content = content
        if !isCurrent { laidOutSize = .zero }
        frame = bounds
        if laidOutSize != bounds.size { rebuild() }
    }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        if newSize != laidOutSize { rebuild() }
    }

    // MARK: Layout

    private struct Column {
        var y: CGFloat = 0
        var views: [NSView] = []

        mutating func add(_ view: NSView, x: CGFloat, size: NSSize, spacing: CGFloat) {
            y += spacing
            view.frame = NSRect(x: x, y: y, width: size.width, height: size.height)
            y += size.height
            views.append(view)
        }
    }

    private static let scales: [CGFloat] = [1, 0.9, 0.8, 0.7, 0.62]

    private func rebuild() {
        laidOutSize = bounds.size
        guard let content, bounds.width > 0, bounds.height > 0 else { return }
        let column = column(for: content, in: bounds.size)
        subviews = column.views
    }

    private func column(for content: CardContent, in size: NSSize) -> Column {
        var column = Column()
        for scale in Self.scales {
            column = side == .front
                ? front(content, size: size, scale: scale)
                : back(content, size: size, scale: scale)
            if column.y <= size.height { break }
        }
        return column
    }

    /// Whether everything is visible at this size, for the layout check in `Measurement`.
    func fits(_ content: CardContent, in size: NSSize) -> Bool {
        column(for: content, in: size).y <= size.height
    }

    private func front(_ content: CardContent, size: NSSize, scale: CGFloat) -> Column {
        let card = content.unit.card
        let strings = content.strings
        let inset: CGFloat = 40
        let width = size.width - 2 * inset
        var column = Column()

        let eyebrow = eyebrow(content.isReview ? strings.reviewEyebrow : strings.promptEyebrow, alignment: .center)
        column.add(eyebrow, x: inset, size: fit(eyebrow, width), spacing: 32)

        if content.promptIsChinese {
            let hanzi = hanzi(card.word, onOneLine: [96], onTwo: [80, 64, 52, 44], scale: scale, width: width,
                              showsPinyin: content.showsPromptPinyin, centered: true)
            column.add(hanzi, x: inset, size: NSSize(width: width, height: hanzi.size(fitting: width).height), spacing: 20)
            // A few cards list alternative readings, which cannot sit above single characters.
            if content.showsPromptPinyin, card.word.readings == nil {
                let pinyin = label(card.word.pinyin.attributed(
                    font: .systemFont(ofSize: 22 * scale, weight: .medium), color: Theme.cinnabarDark, alignment: .center
                ))
                column.add(pinyin, x: inset, size: fit(pinyin, width), spacing: 10)
            }
        } else {
            let meaning = card.meaning[content.locale]
            let points: CGFloat = meaning.text.count <= 28 ? 42 : meaning.text.count <= 70 ? 32 : 26
            let prompt = label(meaning.attributed(
                font: .systemFont(ofSize: points * scale, weight: .semibold), color: Theme.ink, alignment: .center
            ))
            column.add(prompt, x: inset, size: fit(prompt, width), spacing: 20)
        }

        // Center the question in the card, with the eyebrow just above it.
        let offset = max(0, (size.height - column.y - 32) / 2)
        for view in column.views { view.frame.origin.y += offset.rounded() }
        column.y += 24
        return column
    }

    private func back(_ content: CardContent, size: NSSize, scale: CGFloat) -> Column {
        let card = content.unit.card
        let locale = content.locale
        let isConcept = card.kind == .concept
        let inset: CGFloat = 36
        let width = size.width - 2 * inset
        var column = Column()

        if isConcept {
            let question = label(card.meaning[locale].attributed(
                font: .systemFont(ofSize: 17 * scale, weight: .medium), color: Theme.muted
            ))
            column.add(question, x: inset, size: fit(question, width), spacing: 34 * scale)
            let answer = label(card.explanation[locale].attributed(
                font: .systemFont(ofSize: 23 * scale, weight: .semibold), color: Theme.ink
            ))
            column.add(answer, x: inset, size: fit(answer, width), spacing: 10 * scale)
        } else {
            addAnswer(to: &column, content: content, inset: inset, width: width, scale: scale)
            let explanation = label(card.explanation[locale].attributed(
                font: .systemFont(ofSize: 15 * max(scale, 0.87)), color: Theme.muted
            ))
            column.add(explanation, x: inset, size: fit(explanation, width), spacing: 18 * scale)
        }

        if card.hasExample { addExample(to: &column, content: content, inset: inset, width: width, scale: scale) }

        // Out of the way of the answer, at the bottom of every card.
        let reference = label(NSAttributedString(string: "\(card.id) · \(content.packTitle)", attributes: [
            .font: NSFont.systemFont(ofSize: 11), .foregroundColor: Theme.muted,
        ]))
        let referenceSize = fit(reference, width)
        reference.frame = NSRect(
            origin: NSPoint(x: inset, y: size.height - 24 - referenceSize.height), size: referenceSize
        )
        column.views.append(reference)
        column.y += 20 * scale + referenceSize.height + 24
        return column
    }

    /// The word with its pinyin and its meaning, whichever of them was asked.
    private func addAnswer(
        to column: inout Column, content: CardContent, inset: CGFloat, width: CGFloat, scale: CGFloat
    ) {
        let card = content.unit.card
        let button: CGFloat = 40
        let picture = card.hasPicture ? Artwork.picture(card.id) : nil
        let pictureSide = (104 * scale).rounded()
        let wordWidth = picture == nil ? width : width - pictureSide - 20
        let textWidth = content.canSpeak ? wordWidth - button - 16 : wordWidth

        let hanzi = hanzi(card.word, onOneLine: [68, 56, 46], onTwo: [46, 38], scale: scale, width: textWidth,
                          showsPinyin: true, centered: false)
        let hanziSize = hanzi.size(fitting: textWidth)
        column.add(hanzi, x: inset, size: hanziSize, spacing: 30 * scale)
        if content.canSpeak {
            let end = hanzi.end(fitting: textWidth)
            speakButton.frame = NSRect(
                x: inset + end.x + 16, y: (hanzi.frame.minY + end.y - button / 2).rounded(), width: button, height: button
            )
            speakButton.layer?.cornerRadius = button / 2
            speakButton.setAccessibilityLabel(content.strings.speak)
            column.views.append(speakButton)
        }
        if let picture {
            // The answer already says what the word means, so VoiceOver skips the drawing.
            let image = NSImageView(image: picture)
            image.imageScaling = .scaleProportionallyUpOrDown
            image.setAccessibilityElement(false)
            image.frame = NSRect(
                x: inset + width - pictureSide, y: hanzi.frame.minY + 4 * scale, width: pictureSide, height: pictureSide
            )
            column.views.append(image)
        }
        if card.word.readings == nil {
            let pinyin = label(card.word.pinyin.attributed(
                font: .systemFont(ofSize: 18 * scale, weight: .medium), color: Theme.cinnabarDark
            ))
            column.add(pinyin, x: inset, size: fit(pinyin, width), spacing: 4 * scale)
        }
        let meaning = label(card.meaning[content.locale].attributed(
            font: .systemFont(ofSize: 24 * scale, weight: .semibold), color: Theme.ink
        ))
        column.add(meaning, x: inset, size: fit(meaning, wordWidth), spacing: 12 * scale)
        if picture != nil { column.y = max(column.y, hanzi.frame.minY + 4 * scale + pictureSide) }
    }

    /// Quieter than the answer: only a line sets it apart, and its pinyin is not in color.
    private func addExample(
        to column: inout Column, content: CardContent, inset: CGFloat, width: CGFloat, scale: CGFloat
    ) {
        let card = content.unit.card
        let line = NSView()
        line.wantsLayer = true
        line.layer?.backgroundColor = Theme.border.cgColor
        column.add(line, x: inset, size: NSSize(width: width, height: 1), spacing: 24 * scale)
        let title = eyebrow(content.strings.example, alignment: .natural)
        column.add(title, x: inset, size: fit(title, width), spacing: 20 * scale)
        let sentence = HanziView(
            card.example, size: (26 * scale).rounded(), showsPinyin: true, centered: false, pinyinColor: Theme.muted
        )
        column.add(sentence, x: inset, size: sentence.size(fitting: width), spacing: 10 * scale)
        if card.example.readings == nil {
            let pinyin = label(card.example.pinyin.attributed(font: .systemFont(ofSize: 14), color: Theme.muted))
            column.add(pinyin, x: inset, size: fit(pinyin, width), spacing: 4 * scale)
        }
        let meaning = label(card.exampleMeaning[content.locale].attributed(
            font: .systemFont(ofSize: 15 * max(scale, 0.87)), color: Theme.muted
        ))
        column.add(meaning, x: inset, size: fit(meaning, width), spacing: 8 * scale)
    }

    // MARK: Pieces

    /// The largest size that keeps the Chinese on one line, or else on two. The smallest takes
    /// as many lines as it needs.
    private func hanzi(
        _ chinese: ChineseText, onOneLine: [CGFloat], onTwo: [CGFloat], scale: CGFloat, width: CGFloat,
        showsPinyin: Bool, centered: Bool
    ) -> HanziView {
        var view: HanziView
        var sizes = onOneLine.map { (size: $0, lines: 1) } + onTwo.map { (size: $0, lines: 2) }
        repeat {
            let size = (sizes[0].size * scale).rounded()
            view = HanziView(chinese, size: size, showsPinyin: showsPinyin, centered: centered)
            if view.lineCount(fitting: width) <= sizes[0].lines { break }
            sizes.removeFirst()
        } while !sizes.isEmpty
        return view
    }

    private func eyebrow(_ text: String, alignment: NSTextAlignment) -> NSTextField {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = alignment
        let field = label(NSAttributedString(string: text.localizedUppercase, attributes: [
            .font: NSFont.systemFont(ofSize: 11, weight: .medium), .foregroundColor: Theme.muted,
            .kern: 1.1, .paragraphStyle: paragraph,
        ]))
        field.setAccessibilityLabel(text)
        return field
    }

    private func label(_ text: NSAttributedString) -> NSTextField {
        let field = NSTextField(labelWithAttributedString: text)
        field.maximumNumberOfLines = 0
        field.lineBreakMode = .byWordWrapping
        field.cell?.wraps = true
        return field
    }

    /// Centered text keeps the full width; the rest is as wide as its words.
    private func fit(_ field: NSTextField, _ width: CGFloat) -> NSSize {
        let size = field.cell?.cellSize(forBounds: NSRect(x: 0, y: 0, width: width, height: 10_000)) ?? .zero
        let isCentered = field.attributedStringValue.length > 0
            && (field.attributedStringValue.attribute(.paragraphStyle, at: 0, effectiveRange: nil) as? NSParagraphStyle)?
            .alignment == .center
        return NSSize(width: isCentered ? width : min(width, size.width.rounded(.up)), height: size.height.rounded(.up))
    }
}

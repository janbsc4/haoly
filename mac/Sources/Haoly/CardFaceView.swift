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
            let hanzi = hanzi(card.word, sizes: [96, 80, 64, 52, 44], scale: scale, width: width, lines: 2,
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
        let strings = content.strings
        let locale = content.locale
        let isConcept = card.kind == .concept
        let inset: CGFloat = 36
        let width = size.width - 2 * inset
        var column = Column()

        let reference = label(NSAttributedString(string: "\(card.id) · \(content.packTitle)", attributes: [
            .font: NSFont.systemFont(ofSize: 11, weight: .medium), .foregroundColor: Theme.muted,
        ]))
        let title = eyebrow(strings.answerTitle, alignment: .natural)
        let titleSize = fit(title, width)
        column.add(title, x: inset, size: titleSize, spacing: 28 * scale)
        let referenceSize = fit(reference, width - titleSize.width - 16)
        reference.frame = NSRect(
            x: size.width - inset - referenceSize.width, y: title.frame.minY,
            width: referenceSize.width, height: referenceSize.height
        )
        column.views.append(reference)

        if isConcept {
            let question = label(card.meaning[locale].attributed(
                font: .systemFont(ofSize: 17 * scale, weight: .medium), color: Theme.muted
            ))
            column.add(question, x: inset, size: fit(question, width), spacing: 14 * scale)
            let answer = label(card.explanation[locale].attributed(
                font: .systemFont(ofSize: 23 * scale, weight: .semibold), color: Theme.ink
            ))
            column.add(answer, x: inset, size: fit(answer, width), spacing: 10 * scale)
        } else {
            addAnswer(to: &column, content: content, inset: inset, width: width, scale: scale)
            let explanation = label(card.explanation[locale].attributed(
                font: .systemFont(ofSize: 15 * max(scale, 0.87)), color: Theme.ink
            ))
            column.add(explanation, x: inset, size: fit(explanation, width), spacing: 18 * scale)
        }

        if !card.example.hanzi.text.isEmpty {
            let example = exampleBlock(content, width: width, scale: scale)
            column.add(example, x: inset, size: example.frame.size, spacing: 24 * scale)
        }
        column.y += 28 * scale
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

        let hanzi = hanzi(card.word, sizes: [68, 56, 46, 38], scale: scale, width: textWidth, lines: 2,
                          showsPinyin: true, centered: false)
        let hanziSize = hanzi.size(fitting: textWidth)
        column.add(hanzi, x: inset, size: hanziSize, spacing: 14 * scale)
        if content.canSpeak {
            speakButton.frame = NSRect(
                x: inset + hanziSize.width + 16, y: hanzi.frame.maxY - button - 14 * scale, width: button, height: button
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
            font: .systemFont(ofSize: 27 * scale, weight: .semibold), color: Theme.ink
        ))
        column.add(meaning, x: inset, size: fit(meaning, wordWidth), spacing: 8 * scale)
        if picture != nil { column.y = max(column.y, hanzi.frame.minY + 4 * scale + pictureSide) }
    }

    private func exampleBlock(_ content: CardContent, width: CGFloat, scale: CGFloat) -> NSView {
        let card = content.unit.card
        let inset: CGFloat = 20
        let inner = width - 2 * inset
        var column = Column()
        let title = eyebrow(content.strings.example, alignment: .natural)
        column.add(title, x: inset, size: fit(title, inner), spacing: 16 * scale)
        let sentence = HanziView(card.example, size: (26 * scale).rounded(), showsPinyin: true, centered: false)
        column.add(sentence, x: inset, size: sentence.size(fitting: inner), spacing: 10 * scale)
        if card.example.readings == nil {
            let pinyin = label(card.example.pinyin.attributed(font: .systemFont(ofSize: 14), color: Theme.cinnabarDark))
            column.add(pinyin, x: inset, size: fit(pinyin, inner), spacing: 4 * scale)
        }
        let meaning = label(card.exampleMeaning[content.locale].attributed(
            font: .systemFont(ofSize: 15 * max(scale, 0.87)), color: Theme.muted
        ))
        column.add(meaning, x: inset, size: fit(meaning, inner), spacing: 8 * scale)

        let block = ExampleBlockView(frame: NSRect(x: 0, y: 0, width: width, height: column.y + 18 * scale))
        block.subviews = column.views
        return block
    }

    // MARK: Pieces

    /// The largest of `sizes` that keeps the Chinese within `lines`.
    private func hanzi(
        _ chinese: ChineseText, sizes: [CGFloat], scale: CGFloat, width: CGFloat, lines: Int,
        showsPinyin: Bool, centered: Bool
    ) -> HanziView {
        var view = HanziView(chinese, size: (sizes[0] * scale).rounded(), showsPinyin: showsPinyin, centered: centered)
        for size in sizes.dropFirst() where view.lineCount(fitting: width) > (size == sizes[1] ? 1 : lines) {
            view = HanziView(chinese, size: (size * scale).rounded(), showsPinyin: showsPinyin, centered: centered)
        }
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

private final class ExampleBlockView: NSView {
    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        layer?.backgroundColor = Theme.surfaceWarm.cgColor
        layer?.cornerRadius = 18
        layer?.cornerCurve = .continuous
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }
}

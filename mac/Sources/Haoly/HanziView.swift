import AppKit
import HaolyCore

/// Chinese with each character's pinyin centered above it. Force-click or
/// three-finger tap a word to look it up in the macOS dictionaries.
final class HanziView: NSView {
    /// A character with its reading and any punctuation that must not start a line.
    private struct Cluster {
        let range: NSRange
        let hanzi: CTLine
        let reading: CTLine?
        let hanziWidth: CGFloat
        let readingWidth: CGFloat
        /// The part of `hanziWidth` the reading is centered on, without the punctuation.
        let characterWidth: CGFloat
        var leading: CGFloat { max(0, (readingWidth - characterWidth) / 2) }
        var width: CGFloat { leading + max(hanziWidth, characterWidth + leading) }
    }

    private struct Line {
        var clusters: ArraySlice<Cluster>
        var width: CGFloat
    }

    private let text: NSAttributedString
    private let clusters: [Cluster]
    private let size: CGFloat
    private let centered: Bool
    private let gap: CGFloat
    private let readingHeight: CGFloat
    private let hanziAscent: CGFloat
    private let hanziHeight: CGFloat
    private let lineSpacing: CGFloat

    init(
        _ chinese: ChineseText, size: CGFloat, showsPinyin: Bool, centered: Bool,
        pinyinColor: NSColor = Theme.cinnabarDark
    ) {
        let font = Theme.hanziFont(size)
        let readingFont = NSFont.systemFont(ofSize: max(12, (size * 0.3).rounded()), weight: .medium)
        let readings = showsPinyin ? chinese.readings : nil
        text = Self.withLatinInInterfaceFont(chinese.hanzi.attributed(font: font, color: Theme.ink), size: size)
        self.size = size
        self.centered = centered
        gap = readings == nil ? 0 : (size * 0.12).rounded()
        readingHeight = readings == nil ? 0 : (readingFont.ascender - readingFont.descender).rounded(.up)
        hanziAscent = font.ascender.rounded(.up)
        hanziHeight = (font.ascender - font.descender).rounded(.up)
        lineSpacing = (size * 0.2).rounded()
        clusters = Self.clusters(text, readings: readings, readingFont: readingFont, pinyinColor: pinyinColor)
        super.init(frame: .zero)
        wantsLayer = true
        layerContentsRedrawPolicy = .onSetNeedsDisplay
        setAccessibilityElement(true)
        setAccessibilityRole(.staticText)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }

    // MARK: Layout

    private static func clusters(
        _ text: NSAttributedString, readings: [String]?, readingFont: NSFont, pinyinColor: NSColor
    ) -> [Cluster] {
        let string = text.string as NSString
        var characters: [NSRange] = []
        string.enumerateSubstrings(
            in: NSRange(location: 0, length: string.length), options: .byComposedCharacterSequences
        ) { _, range, _, _ in characters.append(range) }

        // Each Han character starts a cluster; what follows it (punctuation) or a
        // Latin word stays together.
        var ranges: [(character: NSRange, whole: NSRange, isHan: Bool)] = []
        for range in characters {
            let isHan = string.substring(with: range).unicodeScalars.first.map { $0.properties.isIdeographic } ?? false
            if isHan || ranges.isEmpty || (ranges[ranges.endIndex - 1].isHan && startsWord(string, range)) {
                ranges.append((range, range, isHan))
            } else {
                ranges[ranges.endIndex - 1].whole.length += range.length
            }
        }

        var remaining = (readings ?? [])[...]
        return ranges.map { character, whole, isHan in
            let hanzi = CTLineCreateWithAttributedString(text.attributedSubstring(from: whole))
            let isName = text.attribute(.foregroundColor, at: whole.location, effectiveRange: nil) as? NSColor == Theme.properName
            let reading = (isHan ? remaining.popFirst() : nil).map {
                CTLineCreateWithAttributedString(NSAttributedString(string: $0, attributes: [
                    .font: readingFont, .foregroundColor: isName ? Theme.properName : pinyinColor,
                ]))
            }
            let letterGap = reading == nil ? 0 : readingFont.pointSize * 0.3
            return Cluster(
                range: whole,
                hanzi: hanzi,
                reading: reading,
                hanziWidth: CTLineGetTypographicBounds(hanzi, nil, nil, nil),
                readingWidth: reading.map { CTLineGetTypographicBounds($0, nil, nil, nil) + letterGap } ?? 0,
                characterWidth: isHan ? CTLineGetOffsetForStringIndex(hanzi, character.length, nil) : 0
            )
        }
    }

    /// The Chinese font sets Latin names in a serif that fits nothing else on the card.
    private static func withLatinInInterfaceFont(_ text: NSAttributedString, size: CGFloat) -> NSAttributedString {
        let result = NSMutableAttributedString(attributedString: text)
        let font = NSFont.systemFont(ofSize: size * 0.92, weight: .semibold)
        for word in text.string.matches(of: /\p{Latin}[\p{Latin}\d]*/) {
            result.addAttribute(.font, value: font, range: NSRange(word.range, in: text.string))
        }
        return result
    }

    private static func startsWord(_ string: NSString, _ range: NSRange) -> Bool {
        string.substring(with: range).unicodeScalars.allSatisfy(CharacterSet.alphanumerics.contains)
    }

    /// As few lines as fit, about equally long, so that no character ends up alone on the last one.
    private func lines(in width: CGFloat) -> [Line] {
        let lines = filledLines(in: width)
        guard lines.count > 1 else { return lines }
        // The narrowest width that takes no more lines.
        var (tooNarrow, narrowest) = (CGFloat(0), width)
        while narrowest - tooNarrow > 1 {
            let middle = (tooNarrow + narrowest) / 2
            if filledLines(in: middle).count > lines.count { tooNarrow = middle } else { narrowest = middle }
        }
        return filledLines(in: narrowest)
    }

    private func filledLines(in width: CGFloat) -> [Line] {
        var lines: [Line] = []
        for index in clusters.indices {
            let cluster = clusters[index]
            if var line = lines.last, line.width + cluster.width <= width {
                line.clusters = clusters[line.clusters.startIndex...index]
                line.width += cluster.width
                lines[lines.endIndex - 1] = line
            } else {
                lines.append(Line(clusters: clusters[index...index], width: cluster.width))
            }
        }
        return lines
    }

    private var lineHeight: CGFloat { readingHeight + gap + hanziHeight }

    func size(fitting width: CGFloat) -> NSSize {
        let lines = lines(in: width)
        let height = CGFloat(lines.count) * (lineHeight + lineSpacing) - lineSpacing
        return NSSize(width: (lines.map(\.width).max() ?? 0).rounded(.up), height: max(0, height))
    }

    func lineCount(fitting width: CGFloat) -> Int { filledLines(in: width).count }

    /// Where the last line ends, halfway up its characters.
    func end(fitting width: CGFloat) -> NSPoint {
        let lines = lines(in: width)
        let baseline = CGFloat(lines.count) * (lineHeight + lineSpacing) - lineSpacing - hanziHeight + hanziAscent
        // Chinese characters reach from a little below the baseline to most of the ascent.
        return NSPoint(x: lines.last?.width ?? 0, y: baseline - 0.38 * size)
    }

    /// Every cluster with the left end of its baseline, in this view's coordinates.
    private func positions() -> [(cluster: Cluster, origin: NSPoint)] {
        lines(in: bounds.width).enumerated().flatMap { row, line in
            var x = centered ? ((bounds.width - line.width) / 2).rounded() : 0
            let baseline = CGFloat(row) * (lineHeight + lineSpacing) + readingHeight + gap + hanziAscent
            return line.clusters.map { cluster in
                defer { x += cluster.width }
                return (cluster, NSPoint(x: x + cluster.leading, y: baseline))
            }
        }
    }

    // MARK: Drawing

    override func draw(_ dirtyRect: NSRect) {
        guard let context = NSGraphicsContext.current?.cgContext else { return }
        context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
        for (cluster, origin) in positions() {
            context.textPosition = origin
            CTLineDraw(cluster.hanzi, context)
            guard let reading = cluster.reading else { continue }
            let width = CTLineGetTypographicBounds(reading, nil, nil, nil)
            context.textPosition = NSPoint(
                x: origin.x + (cluster.characterWidth - width) / 2,
                y: origin.y - hanziAscent - gap - 2
            )
            CTLineDraw(reading, context)
        }
    }

    // MARK: Look Up and VoiceOver

    override func quickLook(with event: NSEvent) {
        let point = convert(event.locationInWindow, from: nil)
        let positions = positions()
        guard let hit = positions.first(where: { cluster, origin in
            NSRect(
                x: origin.x - cluster.leading, y: origin.y - hanziAscent - gap - readingHeight,
                width: cluster.width, height: lineHeight
            ).contains(point)
        }) else { return super.quickLook(with: event) }
        // A zero-length range lets the dictionary choose the whole word.
        showDefinition(for: text, range: NSRange(location: hit.cluster.range.location, length: 0), options: nil) { word in
            positions.last { $0.cluster.range.location <= word.location }?.origin ?? hit.origin
        }
    }

    override func accessibilityValue() -> Any? { text.string }

    override func accessibilityNumberOfCharacters() -> Int { text.length }

    /// Tells VoiceOver to read this with a Chinese voice.
    override func accessibilityAttributedString(for range: NSRange) -> NSAttributedString? {
        guard NSMaxRange(range) <= text.length else { return nil }
        return NSAttributedString(
            string: (text.string as NSString).substring(with: range), attributes: [.accessibilityLanguage: "zh-CN"]
        )
    }
}

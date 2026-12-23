import AppKit
import HaolyCore

/// The web app's colors, from `src/styles/brand.css`.
enum Theme {
    static let paper = color(0xFCF4F2)
    static let surface = color(0xFFFCFB)
    static let surfaceWarm = color(0xF7E8EC)
    static let ink = color(0x2B0A1E)
    static let muted = color(0x6E4558)
    static let border = color(0xF0DDE3)
    static let primary = color(0xC2185B)
    static let primarySoft = color(0xFFE3EE)
    static let cinnabarDark = color(0xA32C10)
    static let properName = color(0x75428F)

    private static func color(_ hex: Int) -> NSColor {
        let channel = { (shift: Int) in CGFloat((hex >> shift) & 0xFF) / 255 }
        return NSColor(srgbRed: channel(16), green: channel(8), blue: channel(0), alpha: 1)
    }

    static func hanziFont(_ size: CGFloat) -> NSFont {
        NSFont(name: "STSongti-SC-Bold", size: size) ?? .systemFont(ofSize: size, weight: .semibold)
    }
}

extension StyledText {
    /// The text ready to draw, with proper names in lilac.
    func attributed(
        font: NSFont, color: NSColor, alignment: NSTextAlignment = .natural
    ) -> NSAttributedString {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = alignment
        paragraph.lineHeightMultiple = 1.08
        let result = NSMutableAttributedString(
            string: text, attributes: [.font: font, .foregroundColor: color, .paragraphStyle: paragraph]
        )
        for range in nameRanges {
            result.addAttribute(.foregroundColor, value: Theme.properName, range: range)
        }
        return result
    }
}

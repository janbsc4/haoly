import AppKit
import HaolyCore
import SwiftUI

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
    static let jade = color(0x0C704E)
    static let cinnabarDark = color(0xA32C10)
    static let properName = color(0x75428F)

    /// A color written as in CSS, such as `#df4526`.
    static func color(_ css: String) -> NSColor {
        guard let hex = Int(css.dropFirst(), radix: 16) else { fatalError("Not a color: \(css)") }
        return color(hex)
    }

    private static func color(_ hex: Int) -> NSColor {
        let channel = { (shift: Int) in CGFloat((hex >> shift) & 0xFF) / 255 }
        return NSColor(srgbRed: channel(16), green: channel(8), blue: channel(0), alpha: 1)
    }

    static func hanziFont(_ size: CGFloat) -> NSFont {
        NSFont(name: "STSongti-SC-Bold", size: size) ?? .systemFont(ofSize: size, weight: .semibold)
    }
}

/// The web app's drawings, exported as SVG files by `scripts/build_mac_data.mjs`.
enum Artwork {
    private static var packs: [String: NSImage] = [:]

    /// Not kept: a card's picture is drawn once, while the card before it is on screen.
    static func picture(_ cardId: String) -> NSImage? { load("Pictures", cardId) }

    static func pack(_ id: String) -> NSImage? {
        if let image = packs[id] { return image }
        let image = load("Packs", id)
        packs[id] = image
        return image
    }

    private static func load(_ folder: String, _ name: String) -> NSImage? {
        NSImage(contentsOf: Content.directory.appending(path: "\(folder)/\(name).svg"))
    }
}

extension Color {
    static let paper = Color(nsColor: Theme.paper)
    static let surface = Color(nsColor: Theme.surface)
    static let surfaceWarm = Color(nsColor: Theme.surfaceWarm)
    static let ink = Color(nsColor: Theme.ink)
    static let muted = Color(nsColor: Theme.muted)
    static let hairline = Color(nsColor: Theme.border)
    static let raspberry = Color(nsColor: Theme.primary)

    init(css: String) { self.init(nsColor: Theme.color(css)) }
}

/// A button that is only words, as links are on the web.
struct TextButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(Color.raspberry)
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(.rect)
            .pointerStyle(.link)
    }
}

/// A SwiftUI screen as a view that does not decide how large its window is.
func hosting(_ screen: some View) -> NSView {
    let view = NSHostingView(rootView: screen.foregroundStyle(Color.ink).tint(.raspberry))
    view.sizingOptions = []
    return view
}

extension AppLocale {
    /// Copy that only the Mac app has.
    func text(_ es: String, _ en: String) -> String { self == .es ? es : en }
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

/// SwiftUI's `State` property wrapper. From the macOS 27 SDK on, `@State` itself is
/// a macro whose plugin only comes with Xcode, not with the Command Line Tools.
typealias ViewState = SwiftUI.State

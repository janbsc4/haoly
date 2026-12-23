import HaolyCore
import SwiftUI

/// A pack as a red envelope, like `PackEnvelope.tsx`: the flap is held by a seal
/// with the pack's Hanzi, and once open the card inside shows it instead.
struct PackEnvelope: View {
    /// The seal pops, the flap folds up and the card rises.
    static let openingDuration = 1.05

    let pack: Pack
    let width: CGFloat
    var isOpen = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        // The web drawing is 132 wide and 200 high.
        let scale = width / 132
        let colors = pack.colors
        ZStack(alignment: .top) {
            RoundedRectangle(cornerRadius: 12 * scale)
                .fill(Color(css: colors.deep))
                .shadow(color: Color(red: 90 / 255, green: 10 / 255, blue: 40 / 255, opacity: 0.16), radius: 8, y: 6)
            card(scale)
            if let front = Artwork.pack(pack.id) {
                Image(nsImage: front).resizable().clipShape(.rect(cornerRadius: 12 * scale))
            }
            Flap()
                .fill(Color(css: colors.flap))
                .frame(height: 62 * scale)
                .clipShape(.rect(topLeadingRadius: 12 * scale, topTrailingRadius: 12 * scale))
                .scaleEffect(y: isOpen ? 0 : 1, anchor: .top)
                .animation(animation(.easeIn(duration: 0.32), delay: 0.24), value: isOpen)
            seal(scale)
        }
        .frame(width: width, height: 200 * scale)
        .accessibilityHidden(true)
    }

    private func card(_ scale: CGFloat) -> some View {
        RoundedRectangle(cornerRadius: 8 * scale)
            .fill(Color.surface)
            .shadow(color: .ink.opacity(0.18), radius: 4, y: 2)
            .overlay(alignment: .top) {
                hanzi(size: 45 * scale, color: pack.colors.deep).padding(.top, 5 * scale)
            }
            .frame(width: 98 * scale, height: 120 * scale)
            // Sealed, it waits out of sight behind the front.
            .offset(y: isOpen ? -14 * scale : 58 * scale)
            .opacity(isOpen ? 1 : 0)
            .animation(animation(.timingCurve(0.2, 0.9, 0.3, 1.2, duration: 0.52), delay: 0.48), value: isOpen)
    }

    private func seal(_ scale: CGFloat) -> some View {
        Circle()
            .fill(Color(css: pack.colors.seal))
            .overlay { hanzi(size: 33 * scale, color: pack.colors.mark) }
            .frame(width: 50 * scale, height: 50 * scale)
            .scaleEffect(isOpen ? 0.6 : 1)
            .opacity(isOpen ? 0 : 1)
            .animation(animation(.easeIn(duration: 0.3), delay: 0), value: isOpen)
            .offset(y: 31 * scale)
    }

    private func hanzi(size: CGFloat, color: String) -> some View {
        Text(pack.mark)
            .font(.custom("PingFangSC-Semibold", fixedSize: size))
            .foregroundStyle(Color(css: color))
            .fixedSize()
    }

    private func animation(_ animation: Animation, delay: Double) -> Animation? {
        reduceMotion ? nil : animation.delay(delay)
    }
}

/// `M0 0H132V34Q66 88 0 34z`, drawn 132 wide and 62 high.
private struct Flap: Shape {
    nonisolated func path(in rect: CGRect) -> Path {
        let edge = rect.height * 34 / 62
        var path = Path()
        path.move(to: .zero)
        path.addLine(to: CGPoint(x: rect.width, y: 0))
        path.addLine(to: CGPoint(x: rect.width, y: edge))
        path.addQuadCurve(
            to: CGPoint(x: 0, y: edge), control: CGPoint(x: rect.width / 2, y: rect.height * 88 / 62)
        )
        path.closeSubpath()
        return path
    }
}

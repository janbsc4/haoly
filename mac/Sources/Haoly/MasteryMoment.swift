import AppKit
import SwiftUI

/// The last recall a card needed, as in `src/lib/masteryMoment.ts`: it gets a stamp and flies
/// to Mastered. All of it is a picture in a window of its own, which also lies over the sidebar
/// and takes no clicks, so the learner can already go on with the next card.
enum MasteryMoment {
    private static let landing = 0.15
    private static let leaving = 0.4
    private static let arriving = 0.83
    private static let duration = 0.9

    /// `offset` is how far a swipe has moved the card. `goal` is in the window's coordinates;
    /// without one the card fades where it is.
    static func play(_ face: NSView, from offset: CGFloat, to goal: NSRect?, reducesMotion: Bool) {
        guard let window = face.window, let picture = picture(of: face) else { return }
        let frame = face.convert(face.bounds, to: nil)

        let card = CALayer()
        card.frame = frame
        card.contents = picture
        card.cornerRadius = 22
        card.cornerCurve = .continuous
        card.masksToBounds = true
        card.backgroundColor = Theme.surface.cgColor
        card.borderColor = Theme.border.cgColor
        card.borderWidth = 1
        // Once the animation is over.
        card.opacity = 0
        let stamp = stamp(scale: window.backingScaleFactor)
        stamp.position = CGPoint(x: card.bounds.midX, y: card.bounds.midY)
        card.addSublayer(stamp)

        let stage = NSWindow(contentRect: window.frame, styleMask: .borderless, backing: .buffered, defer: false)
        stage.isReleasedWhenClosed = false
        stage.isOpaque = false
        stage.backgroundColor = .clear
        stage.hasShadow = false
        stage.ignoresMouseEvents = true
        stage.animationBehavior = .none
        let view = NSView()
        view.layer = CALayer()
        view.wantsLayer = true
        view.setAccessibilityHidden(true)
        stage.contentView = view
        view.layer?.addSublayer(card)
        window.addChildWindow(stage, ordered: .above)

        if reducesMotion {
            card.add(animation("opacity", [1, 1, 0], at: [0, 0.42, 0.7]), forKey: "fade")
        } else {
            let center = CGPoint(x: frame.midX, y: frame.midY)
            let end = goal.map { CGPoint(x: $0.midX, y: $0.midY) } ?? center
            let flight = CAMediaTimingFunction(controlPoints: 0.55, 0, 0.3, 1)
            let straight = CAMediaTimingFunction(name: .linear)
            let move = animation(
                "position", [CGPoint(x: center.x + offset, y: center.y), center, center, end, end],
                at: [0, landing, leaving, arriving, duration]
            )
            move.timingFunctions = [CAMediaTimingFunction(name: .easeOut), straight, flight, straight]
            card.add(move, forKey: "move")
            // The stamp presses it down.
            let size = animation(
                "transform.scale", [1, 1, 0.975, 1, 1, 0.09, 0.045],
                at: [0, landing, landing + 0.045, landing + 0.125, leaving, arriving, duration]
            )
            size.timingFunctions = [straight, straight, straight, straight, flight, straight]
            card.add(size, forKey: "size")
            card.add(animation("opacity", [1, 1, 0], at: [0, arriving, duration]), forKey: "fade")

            let fall = CAMediaTimingFunction(controlPoints: 0.5, 0, 0.9, 0.6)
            for (key, from) in [("opacity", 0), ("transform.scale", 2.2)] {
                let falling = animation(key, [from, 1], at: [0, landing])
                falling.timingFunctions = [fall]
                stamp.add(falling, forKey: key)
            }
        }

        Task {
            try? await Task.sleep(for: .seconds(duration + 0.1))
            window.removeChildWindow(stage)
            stage.close()
        }
    }

    /// When the card has reached its goal.
    static var arrival: Duration { .seconds(arriving - 0.05) }

    private static func animation(_ key: String, _ values: [Any], at times: [Double]) -> CAKeyframeAnimation {
        let animation = CAKeyframeAnimation(keyPath: key)
        let end = times.last ?? duration
        animation.values = values
        animation.keyTimes = times.map { NSNumber(value: $0 / end) }
        animation.duration = end
        animation.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
        return animation
    }

    private static func picture(of view: NSView) -> CGImage? {
        guard let image = view.bitmapImageRepForCachingDisplay(in: view.bounds) else { return nil }
        view.cacheDisplay(in: view.bounds, to: image)
        return image.cgImage
    }

    /// 熟, for what one knows well.
    private static func stamp(scale: CGFloat) -> CALayer {
        let renderer = ImageRenderer(
            content: Text(verbatim: "熟")
                .font(.custom("PingFangSC-Semibold", fixedSize: 78))
                .foregroundStyle(Color.surface)
                .frame(width: 114, height: 114)
                .background(Color.raspberry, in: .rect(cornerRadius: 21))
                .padding(5)
                .background(Color.surface, in: .rect(cornerRadius: 26))
                .padding(5)
                .background(Color.raspberry, in: .rect(cornerRadius: 31))
        )
        renderer.scale = scale
        let stamp = CALayer()
        stamp.bounds = CGRect(x: 0, y: 0, width: 134, height: 134)
        stamp.contents = renderer.cgImage
        stamp.contentsScale = scale
        stamp.transform = CATransform3DMakeRotation(9 * .pi / 180, 0, 0, 1)
        return stamp
    }
}

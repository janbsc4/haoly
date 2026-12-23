import AppKit

/// The study card: two faces and a flip that runs in Core Animation's render
/// server, so work on the main thread cannot make it stutter.
final class StudyCardView: NSView {
    enum Key { case space, one, two, three }

    var onKey: ((Key) -> Void)?
    var onSpeak: (() -> Void)?

    private(set) lazy var front = CardFaceView(side: .front, onSpeak: #selector(speak), target: self)
    private(set) lazy var back = CardFaceView(side: .back, onSpeak: #selector(speak), target: self)
    private(set) var content: CardContent?
    private var isRevealed = false
    /// Tells a finished flip whether another card has replaced it meanwhile.
    private var transition = 0

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        subviews = [back, front]
        focusRingType = .none
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        front.frame = bounds
        back.frame = bounds
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        window?.makeFirstResponder(self)
    }

    // MARK: Content

    /// Both faces are laid out together, so revealing only has to animate.
    func update(_ new: CardContent, isRevealed revealed: Bool) {
        let previous = content
        let isNewCard = previous?.presentation != new.presentation
        if isNewCard || previous?.looksDifferent(from: new) == true {
            content = new
            front.show(new)
            back.show(new)
        }
        if isNewCard {
            isRevealed = revealed
            showWithoutFlip(animated: previous != nil)
            window?.makeFirstResponder(self)
        } else if revealed != isRevealed {
            isRevealed = revealed
            flip()
        }
    }

    private var reducesMotion: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }

    private func showWithoutFlip(animated: Bool) {
        transition += 1
        for face in [front, back] {
            face.layer?.removeAllAnimations()
            face.isHidden = (face === back) != isRevealed
        }
        guard animated, let layer = (isRevealed ? back : front).layer else { return }
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 0
        fade.duration = 0.14
        fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
        fade.preferredFrameRateRange = Self.frameRate
        layer.add(fade, forKey: "arrive")
    }

    // MARK: Flip

    private static let flipDuration = 0.36
    private static let frameRate = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)

    private func flip() {
        transition += 1
        let current = transition
        let incoming = isRevealed ? back : front
        let outgoing = isRevealed ? front : back
        incoming.isHidden = false
        outgoing.isHidden = false
        // Without this, a face shown for the first time would be drawn mid-flip.
        incoming.layoutSubtreeIfNeeded()

        CATransaction.begin()
        CATransaction.setCompletionBlock { [weak self] in
            MainActor.assumeIsolated {
                guard let self, self.transition == current else { return }
                outgoing.isHidden = true
                for face in [incoming, outgoing] { face.layer?.removeAllAnimations() }
                NSAccessibility.post(element: incoming, notification: .layoutChanged)
            }
        }
        if reducesMotion {
            crossfade(from: outgoing, to: incoming)
        } else {
            turn(outgoing, from: 0)
            turn(incoming, from: -.pi)
        }
        CATransaction.commit()
    }

    /// Half a turn from `start`, visible only while the face points at the learner.
    private func turn(_ face: CardFaceView, from start: Double) {
        guard let layer = face.layer else { return }
        let steps = 36
        let angles = (0...steps).map { step in
            // Fast at first: the answer faces the learner after about 75 ms.
            start + .pi * (1 - pow(1 - Double(step) / Double(steps), 3))
        }

        let rotation = CAKeyframeAnimation(keyPath: "transform")
        rotation.values = angles.map { NSValue(caTransform3D: Self.rotation($0, around: layer)) }
        rotation.calculationMode = .linear

        let visibility = CAKeyframeAnimation(keyPath: "opacity")
        visibility.values = angles.map { abs($0) < .pi / 2 ? 1 : 0 }
        visibility.keyTimes = nil
        visibility.calculationMode = .linear

        for animation in [rotation, visibility] {
            animation.duration = Self.flipDuration
            animation.preferredFrameRateRange = Self.frameRate
            animation.fillMode = .forwards
            animation.isRemovedOnCompletion = false
        }
        layer.add(rotation, forKey: "turn")
        layer.add(visibility, forKey: "visibility")
    }

    private func crossfade(from outgoing: CardFaceView, to incoming: CardFaceView) {
        for (face, start, end) in [(outgoing, 1.0, 0.0), (incoming, 0.0, 1.0)] {
            let fade = CABasicAnimation(keyPath: "opacity")
            fade.fromValue = start
            fade.toValue = end
            fade.duration = 0.14
            fade.fillMode = .forwards
            fade.isRemovedOnCompletion = false
            face.layer?.add(fade, forKey: "visibility")
        }
    }

    /// AppKit anchors view layers at a corner, so move the center there and back.
    private static func rotation(_ angle: Double, around layer: CALayer) -> CATransform3D {
        let x = layer.bounds.width * (0.5 - layer.anchorPoint.x)
        let y = layer.bounds.height * (0.5 - layer.anchorPoint.y)
        var perspective = CATransform3DIdentity
        perspective.m34 = -1 / 1600
        let turn = CATransform3DConcat(CATransform3DMakeRotation(angle, 0, 1, 0), perspective)
        return CATransform3DConcat(
            CATransform3DConcat(CATransform3DMakeTranslation(-x, -y, 0), turn),
            CATransform3DMakeTranslation(x, y, 0)
        )
    }

    // MARK: Input

    override func keyDown(with event: NSEvent) {
        let key: Key? = switch event.charactersIgnoringModifiers {
        case " ": .space
        case "1": .one
        case "2": .two
        case "3": .three
        default: nil
        }
        guard let key, event.modifierFlags.isDisjoint(with: [.command, .option, .control, .shift]) else {
            return super.keyDown(with: event)
        }
        // One action per press: holding Space must not run through the cards.
        if !event.isARepeat { onKey?(key) }
    }

    @objc private func speak() { onSpeak?() }
}

import AppKit

/// The study card. The flip runs in Core Animation's render server, so work on
/// the main thread cannot make it stutter.
///
/// There are two cards of two faces each: the one on screen, and the next one,
/// already drawn. Faces out of sight are transparent instead of hidden, because
/// a hidden view is only drawn once it appears.
final class StudyCardView: NSView {
    enum Key { case space, one, two, three }

    var onKey: ((Key) -> Void)?
    var onSpeak: (() -> Void)?
    /// The / key, as on the web.
    var onSearch: (() -> Void)?
    /// The word to look up or copy, or nil while it would give the answer away.
    var chineseOnShow: (() -> String?)?
    var makeMenu: (() -> NSMenu)?

    private struct Sides {
        let front, back: CardFaceView

        func show(_ content: CardContent, in bounds: NSRect) {
            front.show(content, in: bounds)
            back.show(content, in: bounds)
        }
    }

    /// Set while measuring, so that Reduce Motion does not replace what is timed.
    var alwaysFlips = false
    private var reducesMotion: Bool {
        !alwaysFlips && NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }

    private lazy var shown = makeSides()
    private lazy var upcoming = makeSides()
    private(set) lazy var visibleFace = shown.front

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        focusRingType = .none
        subviews = [upcoming.back, upcoming.front, shown.back, shown.front]
        reveal(visibleFace)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    private func makeSides() -> Sides {
        Sides(
            front: CardFaceView(side: .front, onSpeak: #selector(speak), target: self),
            back: CardFaceView(side: .back, onSpeak: #selector(speak), target: self)
        )
    }

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        shown.front.frame = bounds
        shown.back.frame = bounds
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        window?.makeFirstResponder(self)
    }

    /// Transparent faces still lie under the pointer, so skip them.
    override func hitTest(_ point: NSPoint) -> NSView? {
        guard !isHidden, frame.contains(point) else { return nil }
        return visibleFace.hitTest(convert(point, from: superview)) ?? self
    }

    // MARK: Content

    /// Lays out and draws a card out of sight, one face at a time so that a key
    /// pressed meanwhile waits for one face at most.
    func prepare(_ content: CardContent) async {
        upcoming.front.show(content, in: bounds)
        try? await Task.sleep(for: .milliseconds(30))
        // Cancelled when the learner has already moved on.
        guard !Task.isCancelled else { return }
        upcoming.back.show(content, in: bounds)
    }

    /// Both faces are ready before the card appears, so revealing only animates.
    func update(_ content: CardContent, isRevealed: Bool) {
        let previous = shown.back.content
        let isNewCard = previous?.isSameCard(as: content) != true
        if isNewCard {
            // Only does what `prepare` has not done.
            upcoming.show(content, in: bounds)
            swap(&shown, &upcoming)
            // Searching changes the card while the learner types.
            if !(window?.firstResponder is NSText) { window?.makeFirstResponder(self) }
        } else if previous?.looksDifferent(from: content) == true {
            shown.show(content, in: bounds)
        }

        let outgoing = visibleFace
        let incoming = isRevealed ? shown.back : shown.front
        guard incoming !== outgoing else { return }
        reveal(incoming)
        guard previous != nil else { return }
        if isNewCard || reducesMotion {
            fadeIn(incoming)
        } else {
            turn(outgoing, from: 0)
            turn(incoming, from: -.pi)
        }
        NSAccessibility.post(element: incoming, notification: .layoutChanged)
    }

    private func reveal(_ visible: CardFaceView) {
        visibleFace = visible
        for face in [shown.front, shown.back, upcoming.front, upcoming.back] {
            face.alphaValue = face === visible ? 1 : 0
            face.setAccessibilityHidden(face !== visible)
            face.layer?.removeAllAnimations()
        }
    }

    // MARK: Animation

    // The faces already have their final state; animations only cover the way there.
    private static let flipDuration = 0.36
    private static let frameRate = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)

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
        visibility.calculationMode = .discrete

        for animation in [rotation, visibility] {
            animation.duration = Self.flipDuration
            animation.preferredFrameRateRange = Self.frameRate
        }
        layer.add(rotation, forKey: "turn")
        layer.add(visibility, forKey: "visibility")
    }

    /// Only the words fade in: the surface stays, and the old words leave at
    /// once, so the two are never read through each other.
    private func fadeIn(_ face: CardFaceView) {
        let fade = CABasicAnimation(keyPath: "opacity")
        fade.fromValue = 0
        fade.duration = 0.14
        fade.timingFunction = CAMediaTimingFunction(name: .easeOut)
        fade.preferredFrameRateRange = Self.frameRate
        for part in face.subviews { part.layer?.add(fade, forKey: "arrive") }
    }

    /// A turn that also moves the card back a little, so that its near edge stays
    /// clear of the progress bar and the buttons.
    ///
    /// AppKit anchors view layers at a corner, so move the center there and back.
    private static func rotation(_ angle: Double, around layer: CALayer) -> CATransform3D {
        let x = layer.bounds.width * (0.5 - layer.anchorPoint.x)
        let y = layer.bounds.height * (0.5 - layer.anchorPoint.y)
        var perspective = CATransform3DIdentity
        perspective.m34 = -1 / 3000
        let scale = 1 - 0.1 * abs(sin(angle))
        let turn = CATransform3DConcat(
            CATransform3DScale(CATransform3DMakeRotation(angle, 0, 1, 0), scale, scale, scale), perspective
        )
        return CATransform3DConcat(
            CATransform3DConcat(CATransform3DMakeTranslation(-x, -y, 0), turn),
            CATransform3DMakeTranslation(x, y, 0)
        )
    }

    // MARK: Input

    override func keyDown(with event: NSEvent) {
        // Shift types the slash on some keyboards.
        if event.characters == "/", event.modifierFlags.isDisjoint(with: [.command, .option, .control]) {
            onSearch?()
            return
        }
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

    override func menu(for event: NSEvent) -> NSMenu? { makeMenu?() }

    /// A force click, or a tap with three fingers.
    override func quickLook(with event: NSEvent) {
        lookUp(at: convert(event.locationInWindow, from: nil))
    }

    /// Shows the word in the system's dictionaries.
    func lookUp(at point: NSPoint? = nil) {
        guard let word = chineseOnShow?() else { return }
        let text = NSAttributedString(string: word, attributes: [.font: Theme.hanziFont(40), .foregroundColor: Theme.ink])
        showDefinition(for: text, at: point ?? NSPoint(x: bounds.midX, y: bounds.midY))
    }
}

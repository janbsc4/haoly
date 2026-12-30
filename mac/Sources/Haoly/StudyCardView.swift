import AppKit
import HaolyCore

/// The study card. The flip runs in Core Animation's render server, so work on
/// the main thread cannot make it stutter.
///
/// There are two cards of two faces each: the one on screen, and the next one,
/// already drawn. Faces out of sight are transparent instead of hidden, because
/// a hidden view is only drawn once it appears.
final class StudyCardView: NSView, NSDraggingSource {
    enum Key { case space, one, two, three }

    var onKey: ((Key) -> Void)?
    var onSpeak: (() -> Void)?
    /// The / key, as on the web.
    var onSearch: (() -> Void)?
    /// The word to look up or copy, or nil while it would give the answer away.
    var chineseOnShow: (() -> String?)?
    var makeMenu: (() -> NSMenu)?
    /// What a swipe over the answer says, or nil in a direction that has no answer.
    var swipeTitle: ((CardSwipe.Direction) -> String?)?
    var onSwipe: ((CardSwipe.Direction) -> Void)?
    var makeDrag: (() -> DraggedCard?)?
    /// The card that the mouse is dragging.
    private(set) var draggedCard: DraggedCard?
    private var mouseDownAt: NSPoint?

    private struct Sides {
        let front, back: CardFaceView

        func show(_ content: CardContent, in bounds: NSRect) {
            front.show(content, in: bounds)
            back.show(content, in: bounds)
        }
    }

    /// Set while measuring or filming, so that Reduce Motion does not replace what is timed or shown.
    var alwaysFlips = false
    var reducesMotion: Bool {
        !alwaysFlips && NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
    }

    private lazy var shown = makeSides()
    private lazy var upcoming = makeSides()
    private(set) lazy var visibleFace = shown.front

    /// The card below, seen while the one on top is swiped away.
    private let below = CardFaceView(side: .front, onSpeak: #selector(StudyCardView.speak), target: nil)
    private let mark = SwipeMark()
    /// The swipe the fingers are making.
    private var swipe: CardSwipe?
    /// A swipe that has counted, until the card it leads to is shown.
    private var countedSwipe: CardSwipe?
    /// Where the fingers hold the visible face, or nil when it lies in its place.
    private var held: CATransform3D?

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        focusRingType = .none
        below.setAccessibilityHidden(true)
        mark.setAccessibilityHidden(true)
        subviews = [below, upcoming.back, upcoming.front, shown.back, shown.front, mark]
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
        below.frame = bounds
        mark.frame = bounds
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        endSwipe()
        NotificationCenter.default.removeObserver(self, name: NSWindow.willBeginSheetNotification, object: nil)
        guard let window else { return }
        window.makeFirstResponder(self)
        // The rest of a swipe does not reach a window with a sheet.
        NotificationCenter.default.addObserver(
            self, selector: #selector(sheetWillBegin), name: NSWindow.willBeginSheetNotification, object: window
        )
    }

    @objc private func sheetWillBegin() {
        if swipe != nil { settle() }
    }

    /// Transparent faces still lie under the pointer, so skip them. So do the texts, which
    /// would keep the mouse from dragging the card.
    override func hitTest(_ point: NSPoint) -> NSView? {
        guard !isHidden, frame.contains(point) else { return nil }
        let hit = visibleFace.hitTest(convert(point, from: superview))
        return hit is NSButton || hit is HanziView ? hit : self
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
        let counted = countedSwipe
        // Space can turn a card that the fingers have already tilted.
        let start = (counted ?? swipe).map(Self.tilt) ?? 0
        reveal(incoming)
        guard previous != nil else { return }
        if isNewCard || reducesMotion {
            fadeIn(incoming)
            if let counted, !reducesMotion { flyAway(outgoing, after: counted) }
        } else {
            // Goes on from where the fingers have turned it to, in their direction.
            let half = start < 0 ? -Double.pi : .pi
            turn(outgoing, from: start, to: half)
            turn(incoming, from: start - half, to: 0)
        }
        NSAccessibility.post(element: incoming, notification: .layoutChanged)
    }

    private func reveal(_ visible: CardFaceView) {
        endSwipe()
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

    /// Visible only while the face points at the learner.
    private func turn(_ face: CardFaceView, from start: Double, to end: Double) {
        guard let layer = face.layer else { return }
        let steps = 36
        let angles = (0...steps).map { step in
            // Fast at first: the answer faces the learner after about 75 ms.
            start + (end - start) * (1 - pow(1 - Double(step) / Double(steps), 3))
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
    private static func rotation(_ angle: Double, around layer: CALayer) -> CATransform3D {
        var perspective = CATransform3DIdentity
        perspective.m34 = -1 / 3000
        let scale = 1 - 0.1 * abs(sin(angle))
        return centered(CATransform3DConcat(
            CATransform3DScale(CATransform3DMakeRotation(angle, 0, 1, 0), scale, scale, scale), perspective
        ), in: layer)
    }

    /// AppKit anchors view layers at a corner, so move the center there and back.
    private static func centered(_ transform: CATransform3D, in layer: CALayer) -> CATransform3D {
        let x = layer.bounds.width * (0.5 - layer.anchorPoint.x)
        let y = layer.bounds.height * (0.5 - layer.anchorPoint.y)
        return CATransform3DConcat(
            CATransform3DConcat(CATransform3DMakeTranslation(-x, -y, 0), transform),
            CATransform3DMakeTranslation(x, y, 0)
        )
    }

    // MARK: Swiping

    private var isAsking: Bool { visibleFace === shown.front }

    /// Follows two fingers on the trackpad, or one on a Magic Mouse. A swipe over the
    /// question turns the card; over the answer it takes the card away. False when the
    /// event is not part of such a gesture.
    func follow(_ event: NSEvent) -> Bool {
        // Not before the card that the last swipe led to is shown.
        if event.phase.contains(.began), countedSwipe == nil {
            swipe = isAsking
                ? CardSwipe(toward: [.left, .right], distance: 60)
                : CardSwipe(toward: Set(CardSwipe.Direction.allCases.filter { swipeTitle?($0) != nil }), distance: 110)
        }
        // Nor is what follows a swipe that has counted, such as its momentum.
        guard var swipe else { return !event.phase.isEmpty || !event.momentumPhase.isEmpty }
        if event.phase.contains(.cancelled) {
            settle()
        } else if event.phase.contains(.ended) {
            // The question turns as soon as it can, not when the fingers leave.
            if !isAsking, let direction = swipe.released(at: event.timestamp) {
                count(swipe, direction)
            } else {
                settle()
            }
        } else {
            let wasArmed = swipe.armed != nil
            // The card goes where the fingers go, whichever way the learner scrolls.
            let x = event.isDirectionInvertedFromDevice ? event.scrollingDeltaX : -event.scrollingDeltaX
            swipe.move(x: x, y: event.scrollingDeltaY, at: event.timestamp)
            self.swipe = swipe
            if swipe.isSideways { place(swipe) }
            if (swipe.armed != nil) != wasArmed {
                NSHapticFeedbackManager.defaultPerformer.perform(.levelChange, performanceTime: .now)
            }
            if isAsking, let direction = swipe.armed { count(swipe, direction) }
        }
        return true
    }

    private func count(_ swipe: CardSwipe, _ direction: CardSwipe.Direction) {
        self.swipe = nil
        countedSwipe = swipe
        if !isAsking { showMark(direction, isArmed: true) }
        onSwipe?(direction)
    }

    private func place(_ swipe: CardSwipe) {
        guard let layer = visibleFace.layer else { return }
        layer.removeAllAnimations()
        if isAsking {
            if !reducesMotion { hold(layer, Self.rotation(Self.tilt(swipe), around: layer)) }
            return
        }
        hold(layer, slide(to: swipe.offset, in: layer))
        below.alphaValue = 1
        let hasAnswer = showMark(swipe.direction, isArmed: swipe.armed != nil)
        mark.alphaValue = hasAnswer ? min(1, abs(swipe.offset) / swipe.distance) : 0
        mark.layer?.transform = CATransform3DMakeTranslation(swipe.offset, 0, 0)
    }

    /// An animation that stands still. AppKit draws every text on a layer again when the
    /// layer's own transform turns it, which takes 3 ms; this moves what is already drawn.
    private func hold(_ layer: CALayer, _ transform: CATransform3D) {
        held = transform
        let hold = CABasicAnimation(keyPath: "transform")
        hold.fromValue = NSValue(caTransform3D: transform)
        hold.toValue = hold.fromValue
        hold.speed = 0
        hold.fillMode = .both
        hold.isRemovedOnCompletion = false
        layer.add(hold, forKey: "hold")
    }

    @discardableResult
    private func showMark(_ direction: CardSwipe.Direction, isArmed: Bool) -> Bool {
        guard let title = swipeTitle?(direction) else { return false }
        mark.show(title, direction == .right ? Theme.primary : Theme.ink, isArmed: isArmed)
        return true
    }

    /// How far the question has turned, in radians.
    private static func tilt(_ swipe: CardSwipe) -> Double {
        0.4 * max(-1, min(1, swipe.offset / swipe.distance))
    }

    /// The card leans into the movement a little, like one pushed over a table.
    private func slide(to offset: Double, in layer: CALayer) -> CATransform3D {
        let lean = reducesMotion ? 0 : 0.05 * offset / max(1, layer.bounds.width)
        return Self.centered(
            CATransform3DConcat(CATransform3DMakeRotation(lean, 0, 0, 1), CATransform3DMakeTranslation(offset, 0, 0)),
            in: layer
        )
    }

    /// Back to the middle, because the swipe did not count.
    private func settle() {
        let start = held
        let markStart = mark.layer?.transform ?? CATransform3DIdentity
        let markOpacity = mark.alphaValue
        endSwipe()
        guard let start, !reducesMotion else { return }
        let spring = CASpringAnimation(keyPath: "transform")
        spring.fromValue = NSValue(caTransform3D: start)
        spring.stiffness = 320
        spring.damping = 30
        spring.duration = spring.settlingDuration
        spring.preferredFrameRateRange = Self.frameRate
        visibleFace.layer?.add(spring, forKey: "settle")
        spring.fromValue = NSValue(caTransform3D: markStart)
        mark.layer?.add(spring, forKey: "settle")
        for (view, opacity) in [(mark, markOpacity), (below, isAsking ? 0 : 1)] as [(NSView, CGFloat)] {
            let fade = CABasicAnimation(keyPath: "opacity")
            fade.fromValue = opacity
            fade.duration = view === below ? spring.duration : 0.15
            // The card below stays until the one on top covers it again.
            if view === below { fade.toValue = opacity }
            view.layer?.add(fade, forKey: "fade")
        }
    }

    /// The card leaves with the fingers. Its face is drawn anew for the card after next
    /// from 180 ms on (`prepare`), so it has to be gone by then.
    private func flyAway(_ face: CardFaceView, after swipe: CardSwipe) {
        for (view, height) in [(face, 1), (mark, 2)] as [(NSView, CGFloat)] {
            guard let layer = view.layer else { continue }
            let end = (swipe.offset < 0 ? -1 : 1) * (abs(swipe.offset) + bounds.width * 0.8)
            let slide = CABasicAnimation(keyPath: "transform")
            let place = { (x: Double) in
                view === self.mark ? CATransform3DMakeTranslation(x, 0, 0) : self.slide(to: x, in: layer)
            }
            slide.fromValue = NSValue(caTransform3D: place(swipe.offset))
            slide.toValue = NSValue(caTransform3D: place(end))
            // Opaque until it is mostly off the next question, so the two are never read
            // through each other.
            let fade = CAKeyframeAnimation(keyPath: "opacity")
            fade.values = [1, 1, 0]
            fade.keyTimes = [0, 0.65, 1]
            // Over the card that takes its place.
            let raise = CABasicAnimation(keyPath: "zPosition")
            raise.fromValue = height
            raise.toValue = height
            let leave = CAAnimationGroup()
            leave.animations = [slide, fade, raise]
            leave.duration = 0.17
            leave.timingFunction = CAMediaTimingFunction(name: .easeOut)
            leave.preferredFrameRateRange = Self.frameRate
            layer.add(leave, forKey: "leave")
        }
    }

    /// Its last recall: a picture of the card gets a stamp and flies to `goal`, in the window's coordinates.
    func celebrateMastery(to goal: NSRect?) {
        MasteryMoment.play(visibleFace, from: countedSwipe?.offset ?? 0, to: goal, reducesMotion: reducesMotion)
        // The picture leaves in place of the card.
        countedSwipe = nil
    }

    private func endSwipe() {
        swipe = nil
        countedSwipe = nil
        held = nil
        visibleFace.layer?.removeAnimation(forKey: "hold")
        mark.layer?.transform = CATransform3DIdentity
        for view in [below, mark] {
            view.alphaValue = 0
            view.layer?.removeAllAnimations()
        }
    }

    /// The session has ended.
    override func viewDidHide() {
        super.viewDidHide()
        endSwipe()
    }

    // MARK: Dragging

    override func mouseDown(with event: NSEvent) {
        mouseDownAt = event.locationInWindow
        super.mouseDown(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        mouseDownAt = nil
        super.mouseUp(with: event)
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = mouseDownAt else { return super.mouseDragged(with: event) }
        let now = event.locationInWindow
        guard hypot(now.x - start.x, now.y - start.y) > 4, let card = makeDrag?() else { return }
        mouseDownAt = nil
        if swipe != nil { settle() }
        draggedCard = card
        beginDraggingSession(with: [card.item(at: convert(now, from: nil))], event: event, source: self)
    }

    func draggingSession(
        _ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext
    ) -> NSDragOperation {
        context == .withinApplication ? [.move, .copy] : .copy
    }

    func draggingSession(_ session: NSDraggingSession, endedAt point: NSPoint, operation: NSDragOperation) {
        draggedCard = nil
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

/// Says what letting go of the card will answer. As large as the card, to move with it,
/// but it stays upright: leaning would leave steps in its straight edges.
private final class SwipeMark: NSView {
    private let pill = NSView()
    private let label = NSTextField(labelWithString: "")
    private var isArmed: Bool?

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        label.font = .systemFont(ofSize: 17, weight: .semibold)
        label.alignment = .center
        pill.wantsLayer = true
        pill.layer?.cornerRadius = 20
        pill.layer?.borderWidth = 2
        pill.addSubview(label)
        addSubview(pill)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Not used from a nib") }

    override var isFlipped: Bool { true }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        // Places the pill again the next time it is shown.
        isArmed = nil
    }

    func show(_ title: String, _ color: NSColor, isArmed: Bool) {
        guard label.stringValue != title || self.isArmed != isArmed else { return }
        self.isArmed = isArmed
        label.stringValue = title
        label.textColor = isArmed ? Theme.surface : color
        pill.layer?.backgroundColor = (isArmed ? color : Theme.surface).cgColor
        pill.layer?.borderColor = color.cgColor
        let text = label.intrinsicContentSize
        let width = (text.width + 40).rounded(.up)
        pill.frame = NSRect(x: ((bounds.width - width) / 2).rounded(), y: 20, width: width, height: 40)
        // Wider than the text, whose last letter would lose its edge.
        label.frame = NSRect(x: 10, y: ((40 - text.height) / 2).rounded(), width: width - 20, height: text.height)
    }
}

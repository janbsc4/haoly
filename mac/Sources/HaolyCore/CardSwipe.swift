import Foundation

/// Two fingers moving sideways over the study card. The card follows them one to one,
/// and this decides when the swipe counts. It knows nothing about views or events, so
/// it can be tested without a trackpad. The web app has the same rules in
/// `src/lib/cardSwipe.ts`.
public struct CardSwipe: Sendable {
    public enum Direction: Sendable, CaseIterable { case left, right }

    /// How far the card has moved; to the right is positive.
    public private(set) var offset = 0.0
    /// How far it has to move to count.
    public let distance: Double

    private enum Axis { case undecided, sideways, other }
    private var axis = Axis.undecided
    private var travel = (x: 0.0, y: 0.0)
    private var speed = 0.0
    private var lastMove: TimeInterval?
    private let offered: Set<Direction>

    public init(toward offered: Set<Direction>, distance: Double) {
        self.offered = offered
        self.distance = distance
    }

    /// Whether the fingers move sideways; until that is clear, the card stays still.
    public var isSideways: Bool { axis == .sideways }

    public var direction: Direction { offset < 0 ? .left : .right }

    /// Where the card goes if the fingers leave it here.
    public var armed: Direction? {
        abs(offset) >= distance && offered.contains(direction) ? direction : nil
    }

    public mutating func move(x: Double, y: Double, at time: TimeInterval) {
        travel.x += x
        travel.y += y
        if axis == .undecided {
            guard hypot(travel.x, travel.y) >= 8 else { return }
            axis = abs(travel.x) > 1.5 * abs(travel.y) ? .sideways : .other
            // From here on, so that the card does not jump.
            travel.x = 0
        }
        guard axis == .sideways else { return }
        // Where there is nothing to answer, the card gives way only a little.
        offset = travel.x * (offered.contains(travel.x < 0 ? .left : .right) ? 1 : 0.2)
        if let lastMove {
            // Smoothed, because the time between two events varies.
            speed = 0.5 * speed + 0.5 * x / max(time - lastMove, 1 / 240)
        }
        lastMove = time
    }

    /// The answer when the fingers leave the trackpad: far enough, or a quick flick.
    public func released(at time: TimeInterval) -> Direction? {
        if let armed { return armed }
        // Fingers that rested before they left did not flick.
        guard let lastMove, time - lastMove < 0.08, offered.contains(direction) else { return nil }
        let isFlick = abs(offset) >= 30 && abs(speed) >= 700 && (speed < 0) == (offset < 0)
        return isFlick ? direction : nil
    }
}

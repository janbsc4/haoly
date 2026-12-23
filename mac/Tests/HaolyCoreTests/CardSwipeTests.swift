import Foundation
import Testing

@testable import HaolyCore

@Suite struct CardSwipeTests {
    /// Moves the fingers in equal steps, 120 a second, and says when the last one was.
    private func drag(_ swipe: inout CardSwipe, x: Double, y: Double = 0, steps: Int) -> TimeInterval {
        for step in 1...steps {
            swipe.move(x: x / Double(steps), y: y / Double(steps), at: Double(step) / 120)
        }
        return Double(steps) / 120
    }

    @Test func aLongSwipeAnswersInItsDirection() {
        for (x, direction) in [(200.0, CardSwipe.Direction.right), (-200, .left)] {
            var swipe = CardSwipe(toward: [.left, .right], distance: 110)
            let end = drag(&swipe, x: x, steps: 100)
            #expect(swipe.armed == direction)
            #expect(swipe.released(at: end + 1) == direction)
        }
    }

    @Test func movingBackBeforeLettingGoDoesNotAnswer() {
        var swipe = CardSwipe(toward: [.left, .right], distance: 110)
        _ = drag(&swipe, x: 200, steps: 100)
        let end = drag(&swipe, x: -150, steps: 100)
        #expect(swipe.armed == nil)
        #expect(swipe.released(at: end) == nil)
    }

    @Test func aQuickFlickAnswersAndAShortSlowOneDoesNot() {
        var flick = CardSwipe(toward: [.left, .right], distance: 110)
        let flicked = drag(&flick, x: 80, steps: 8)
        #expect(flick.armed == nil)
        #expect(flick.released(at: flicked) == .right)
        #expect(flick.released(at: flicked + 0.2) == nil, "the fingers rested first")

        var slow = CardSwipe(toward: [.left, .right], distance: 110)
        let moved = drag(&slow, x: 80, steps: 60)
        #expect(slow.released(at: moved) == nil)
    }

    @Test func scrollingUpOrDownLeavesTheCardAlone() {
        var swipe = CardSwipe(toward: [.left, .right], distance: 110)
        let end = drag(&swipe, x: 150, y: 300, steps: 50)
        #expect(!swipe.isSideways)
        #expect(swipe.offset == 0)
        #expect(swipe.released(at: end) == nil)
    }

    @Test func aDirectionWithoutAnAnswerOnlyGivesWayALittle() {
        var swipe = CardSwipe(toward: [.right], distance: 110)
        let end = drag(&swipe, x: -500, steps: 20)
        #expect(swipe.offset < 0 && swipe.offset > -110)
        #expect(swipe.armed == nil)
        #expect(swipe.released(at: end) == nil)
    }
}

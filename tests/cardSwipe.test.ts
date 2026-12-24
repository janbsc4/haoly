import { CardSwipe } from "../src/lib/cardSwipe";

/** Moves the finger in equal steps, 120 a second, and says when the last one was. */
function drag(swipe: CardSwipe, x: number, y: number, steps: number): number {
  for (let step = 1; step <= steps; step += 1) swipe.move(x / steps, y / steps, (step * 1000) / 120);
  return (steps * 1000) / 120;
}

// The same cases as mac/Tests/HaolyCoreTests/CardSwipeTests.swift.
describe("CardSwipe", () => {
  it("answers in the direction of a long swipe", () => {
    for (const [x, direction] of [[200, "right"], [-200, "left"]] as const) {
      const swipe = new CardSwipe(["left", "right"], 110);
      const end = drag(swipe, x, 0, 100);
      expect(swipe.armed).toBe(direction);
      expect(swipe.released(end + 1000)).toBe(direction);
    }
  });

  it("does not answer when the finger moves back before letting go", () => {
    const swipe = new CardSwipe(["left", "right"], 110);
    drag(swipe, 200, 0, 100);
    const end = drag(swipe, -150, 0, 100);
    expect(swipe.armed).toBeNull();
    expect(swipe.released(end)).toBeNull();
  });

  it("answers a quick flick, but not a short slow swipe", () => {
    const flick = new CardSwipe(["left", "right"], 110);
    const flicked = drag(flick, 80, 0, 8);
    expect(flick.armed).toBeNull();
    expect(flick.released(flicked)).toBe("right");
    expect(flick.released(flicked + 200), "the finger rested first").toBeNull();

    const slow = new CardSwipe(["left", "right"], 110);
    expect(slow.released(drag(slow, 80, 0, 60))).toBeNull();
  });

  it("leaves the card alone while the finger scrolls up or down", () => {
    const swipe = new CardSwipe(["left", "right"], 110);
    const end = drag(swipe, 150, 300, 50);
    expect(swipe.isSideways).toBe(false);
    expect(swipe.offset).toBe(0);
    expect(swipe.released(end)).toBeNull();
  });

  it("gives way only a little in a direction without an answer", () => {
    const swipe = new CardSwipe(["right"], 110);
    const end = drag(swipe, -500, 0, 20);
    expect(swipe.offset).toBeLessThan(0);
    expect(swipe.offset).toBeGreaterThan(-110);
    expect(swipe.armed).toBeNull();
    expect(swipe.released(end)).toBeNull();
  });
});

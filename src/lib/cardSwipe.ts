export type SwipeDirection = "left" | "right";

/** Movement after which it is clear whether the finger swipes or scrolls. */
const DECIDING_DISTANCE = 8;
const FLICK_DISTANCE = 30;
/** Pixels per second. */
const FLICK_SPEED = 700;
/** Fingers that rested this many milliseconds before they left did not flick. */
const FLICK_REST = 80;

/**
 * A finger, or two on a trackpad, moving sideways over the study card. The card follows
 * one to one, and this decides when the swipe counts. The Mac app has the same rules in
 * `mac/Sources/HaolyCore/CardSwipe.swift`. Distances are in pixels, times in milliseconds.
 */
export class CardSwipe {
  /** How far the card has moved; to the right is positive. */
  offset = 0;
  /** Whether the finger moves sideways; until that is clear, the card stays still. */
  isSideways = false;

  private decided = false;
  private x = 0;
  private y = 0;
  private speed = 0;
  private lastMove: number | null = null;

  constructor(
    private readonly offered: readonly SwipeDirection[],
    /** How far the card has to move to count. */
    readonly distance: number,
  ) {}

  get direction(): SwipeDirection {
    return this.offset < 0 ? "left" : "right";
  }

  /** Where the card goes if the finger leaves it here. */
  get armed(): SwipeDirection | null {
    return Math.abs(this.offset) >= this.distance && this.offered.includes(this.direction)
      ? this.direction
      : null;
  }

  move(x: number, y: number, time: number): void {
    this.x += x;
    this.y += y;
    if (!this.decided) {
      if (Math.hypot(this.x, this.y) < DECIDING_DISTANCE) return;
      this.decided = true;
      this.isSideways = Math.abs(this.x) > 1.5 * Math.abs(this.y);
      // From here on, so that the card does not jump.
      this.x = 0;
    }
    if (!this.isSideways) return;
    // Where there is nothing to answer, the card gives way only a little.
    this.offset = this.x * (this.offered.includes(this.x < 0 ? "left" : "right") ? 1 : 0.2);
    if (this.lastMove !== null) {
      // Smoothed, because the time between two events varies.
      const seconds = Math.max(time - this.lastMove, 1000 / 240) / 1000;
      this.speed = 0.5 * this.speed + (0.5 * x) / seconds;
    }
    this.lastMove = time;
  }

  /** The answer when the finger leaves the screen: far enough, or a quick flick. */
  released(time: number): SwipeDirection | null {
    if (this.armed) return this.armed;
    if (this.lastMove === null || time - this.lastMove >= FLICK_REST) return null;
    const isFlick =
      Math.abs(this.offset) >= FLICK_DISTANCE &&
      Math.abs(this.speed) >= FLICK_SPEED &&
      Math.sign(this.speed) === Math.sign(this.offset);
    return isFlick && this.offered.includes(this.direction) ? this.direction : null;
  }
}

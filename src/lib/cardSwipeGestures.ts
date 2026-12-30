import { CardSwipe, type SwipeDirection } from "./cardSwipe";

export interface SwipeableCard {
  element: HTMLElement;
  /** Changes with every card and reveal, so that a swipe never answers a later card. */
  key: string;
  revealed: boolean;
  /** What letting go says or does; a direction without a label leads nowhere. */
  labels: Partial<Record<SwipeDirection, string>>;
}

const TOUCH_DISTANCE = 110;
/** Longer than with a finger: a trackpad does not say when the fingers leave it, so the
 * swipe counts on the way and cannot be taken back by moving back. */
const TRACKPAD_DISTANCE = 160;
/** A pause this long between two trackpad events separates two swipes. What follows
 * sooner, such as momentum, still belongs to the last one. */
const TRACKPAD_PAUSE_MS = 120;
/** Swipes that start this close to the side of the screen belong to the phone's back gesture. */
const SCREEN_EDGE = 24;
const SETTLE_MS = 220;
const LEAVE_MS = 200;

const TRACKPAD = "trackpad";

interface ActiveSwipe {
  card: SwipeableCard;
  source: number | typeof TRACKPAD;
  swipe: CardSwipe;
}

const hasSelection = () => document.getSelection()?.type === "Range";
const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

/** Whether elements can be animated from script and the learner has not asked for less motion. */
function animates(element: HTMLElement): boolean {
  return (
    typeof element.animate === "function" &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
}

/** The card as it is now, over the page, to fly away while the real one shows the next card. */
export function copyOf(element: HTMLElement): HTMLElement {
  const copy = element.cloneNode(true) as HTMLElement;
  // Its place without the swipe, which the copy still has.
  element.style.transform = "";
  const { left, top, width, height } = element.getBoundingClientRect();
  copy.classList.add("is-leaving");
  copy.inert = true;
  Object.assign(copy.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  // Beside the card, where the same styles apply.
  element.after(copy);
  return copy;
}

/**
 * Lets the learner swipe the study card with a finger, or with two on a trackpad. A swipe
 * over the question reveals the answer; over the answer it takes the card away. A mouse
 * keeps selecting text. `onSwipe` gets a copy of the leaving card, and returns true to take
 * it away itself. Returns a function that stops listening.
 */
export function followSwipes(
  panel: HTMLElement,
  current: () => SwipeableCard | null,
  onSwipe: (direction: SwipeDirection, leaving: HTMLElement | null) => boolean,
): () => void {
  let active: ActiveSwipe | null = null;
  let mark: HTMLElement | null = null;
  let settling: Animation | null = null;
  // Outlives a swipe that has counted, until the finger leaves.
  let holdsPage = false;
  let lastTouch = { x: 0, y: 0 };
  let selectedBefore = false;
  let trackpadSwipes = false;
  let lastWheel = -Infinity;
  let trackpadPause = 0;

  function begin(card: SwipeableCard, source: ActiveSwipe["source"]) {
    settle();
    const offered = (["left", "right"] as const).filter((direction) => card.labels[direction]);
    const distance = source === TRACKPAD ? TRACKPAD_DISTANCE : TOUCH_DISTANCE;
    active = { card, source, swipe: new CardSwipe(offered, distance) };
  }

  function follow({ card, source, swipe }: ActiveSwipe, x: number, y: number, time: number) {
    // The card was answered some other way meanwhile.
    if (current()?.key !== card.key) {
      settle();
      return;
    }
    const wasArmed = swipe.armed !== null;
    swipe.move(x, y, time);
    if (!swipe.isSideways) return;
    place(card, swipe);
    if (swipe.armed === null) return;
    if (source === TRACKPAD) count(swipe.armed);
    else if (!wasArmed) navigator.vibrate?.(8);
  }

  function place(card: SwipeableCard, swipe: CardSwipe) {
    const { element } = card;
    settling?.cancel();
    // The card's entrance animation would override the transform.
    element.style.animation = "none";
    element.style.willChange = "transform";
    const lean = animates(element) ? (3 * swipe.offset) / Math.max(1, element.offsetWidth) : 0;
    element.style.transform = `translateX(${swipe.offset}px) rotate(${lean}deg)`;
    showMark(card, swipe);
  }

  function showMark({ element, revealed, labels }: SwipeableCard, swipe: CardSwipe) {
    if (!mark) {
      mark = document.createElement("div");
      mark.setAttribute("aria-hidden", "true");
      // In sight even when the learner has scrolled down a long answer.
      mark.style.top = `${Math.max(0, -element.getBoundingClientRect().top) + 16}px`;
      element.append(mark);
    }
    const label = labels[swipe.direction];
    // Showing the answer is the same in both directions; only Missed it looks different.
    const missed = revealed && swipe.direction === "left";
    mark.className = `swipe-mark${missed ? " is-missed" : ""}${swipe.armed ? " is-armed" : ""}`;
    mark.textContent = label ?? "";
    mark.style.opacity = label ? String(Math.min(1, Math.abs(swipe.offset) / swipe.distance)) : "0";
  }

  function count(direction: SwipeDirection) {
    if (!active) return;
    const { element, revealed } = active.card;
    if (!revealed) {
      onSwipe(direction, null);
      settle();
      return;
    }
    // A flick counts before it has gone far enough to say so.
    if (mark) {
      mark.classList.add("is-armed");
      mark.style.opacity = "1";
    }
    const leaving = animates(element) ? copyOf(element) : null;
    letGo();
    const taken = onSwipe(direction, leaving);
    if (!leaving) return;
    if (!taken) flyOff(leaving, direction);
    // Only the words fade in; the surface of the next card is already there.
    for (const part of element.children) {
      part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: LEAVE_MS, easing: "ease-out" });
    }
  }

  function flyOff(leaving: HTMLElement, direction: SwipeDirection) {
    const end = `translateX(${direction === "left" ? "-" : ""}110vw)`;
    const flight = leaving.animate([{}, { transform: `${end} rotate(${direction === "left" ? -6 : 6}deg)` }], {
      duration: LEAVE_MS,
      // Starts fast, because it goes on from the finger.
      easing: "ease-out",
      fill: "forwards",
    });
    flight.onfinish = () => leaving.remove();
  }

  /** Back to the middle, with nothing left of the swipe. */
  function letGo() {
    window.clearTimeout(trackpadPause);
    if (active) {
      active.card.element.style.transform = "";
      active.card.element.style.willChange = "";
    }
    mark?.remove();
    mark = null;
    active = null;
  }

  /** Lets the card glide back, because the swipe did not count or has only turned it. */
  function settle() {
    const element = active?.card.element;
    const start = element?.style.transform;
    letGo();
    if (!element || !start || !animates(element)) return;
    settling = element.animate([{ transform: start }, { transform: "none" }], {
      duration: SETTLE_MS,
      easing: "cubic-bezier(0.2, 0.7, 0.2, 1)",
    });
  }

  function pointerDown(event: PointerEvent) {
    holdsPage = false;
    // A second finger pinches.
    if (!event.isPrimary) {
      settle();
      return;
    }
    const card = event.pointerType === "mouse" || isZoomed() ? null : current();
    if (!card?.element.contains(event.target as Node)) return;
    if (event.clientX < SCREEN_EDGE || event.clientX > window.innerWidth - SCREEN_EDGE) return;
    begin(card, event.pointerId);
    lastTouch = { x: event.clientX, y: event.clientY };
    selectedBefore = hasSelection();
  }

  function pointerMove(event: PointerEvent) {
    if (active?.source !== event.pointerId) return;
    // A long press has selected a word, and the finger is choosing more.
    if (hasSelection() && !selectedBefore) {
      settle();
      return;
    }
    const { swipe } = active;
    const { x, y } = lastTouch;
    lastTouch = { x: event.clientX, y: event.clientY };
    follow(active, event.clientX - x, event.clientY - y, event.timeStamp);
    holdsPage ||= swipe.isSideways;
  }

  function pointerUp(event: PointerEvent) {
    if (active?.source !== event.pointerId) return;
    const answer = current()?.key === active.card.key ? active.swipe.released(event.timeStamp) : null;
    if (answer) count(answer);
    else settle();
  }

  function pointerCancel(event: PointerEvent) {
    if (active?.source === event.pointerId) settle();
  }

  // Safari can still start to scroll when a sideways swipe drifts up or down.
  function touchMove(event: TouchEvent) {
    if (holdsPage && event.cancelable) event.preventDefault();
  }

  function wheel(event: WheelEvent) {
    // Zooming, and mouse wheels that scroll sideways or by lines.
    if (event.ctrlKey || event.shiftKey || event.deltaMode !== 0) return;
    if (event.timeStamp - lastWheel > TRACKPAD_PAUSE_MS) {
      const card = isZoomed() ? null : current();
      trackpadSwipes = card !== null;
      if (card) begin(card, TRACKPAD);
    }
    lastWheel = event.timeStamp;
    if (!trackpadSwipes) return;
    // Otherwise the browser goes back or forward a page.
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) event.preventDefault();
    if (active?.source !== TRACKPAD) return;
    window.clearTimeout(trackpadPause);
    trackpadPause = window.setTimeout(settle, TRACKPAD_PAUSE_MS);
    follow(active, -event.deltaX, -event.deltaY, event.timeStamp);
  }

  // Leaves sideways movement to the swipe, except on a zoomed page, which needs it to pan.
  function shareTouches() {
    panel.style.touchAction = isZoomed() ? "" : "pan-y pinch-zoom";
  }

  const stop = new AbortController();
  const { signal } = stop;
  shareTouches();
  window.visualViewport?.addEventListener("resize", shareTouches, { signal });
  panel.addEventListener("pointerdown", pointerDown, { signal });
  panel.addEventListener("touchmove", touchMove, { signal, passive: false });
  panel.addEventListener("wheel", wheel, { signal, passive: false });
  // On the document: the touched words can be gone before the finger leaves.
  document.addEventListener("pointermove", pointerMove, { signal });
  document.addEventListener("pointerup", pointerUp, { signal });
  document.addEventListener("pointercancel", pointerCancel, { signal });
  return () => {
    stop.abort();
    letGo();
    panel.style.touchAction = "";
  };
}

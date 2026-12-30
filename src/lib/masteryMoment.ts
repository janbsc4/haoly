import { copyOf } from "./cardSwipeGestures";
import { playChime } from "./chime";

const LANDS_MS = 150;
const STAMP_MS = 400;
const FLIGHT_MS = 500;
const REDUCED_MOTION_MS = 700;

interface MasteryMoment {
  card: HTMLElement;
  /** The card as a swipe has left it, if one answered it. */
  leaving?: HTMLElement | null;
  /** Where mastered cards go. */
  tab: HTMLElement | null;
  muted: boolean;
}

/**
 * The last recall a card needed: it gets a stamp and flies to Mastered. All of it lies
 * over the page and takes no input, so the learner can already go on with the next card.
 */
export function playMasteryMoment({ card, leaving, tab, muted }: MasteryMoment): void {
  if (!muted) playChime();
  if (typeof card.animate !== "function") {
    leaving?.remove();
    return;
  }
  const copy = leaving ?? copyOf(card);
  copy.querySelector(".swipe-mark")?.remove();
  copy.classList.add("is-mastered");

  // In the middle of what is in sight: a long answer can reach beyond the screen.
  const { left, top, width, height } = card.getBoundingClientRect();
  const seenFrom = Math.max(top, 0);
  const x = width / 2;
  const y = (seenFrom + Math.min(top + height, window.innerHeight)) / 2 - top;
  copy.style.transformOrigin = `${x}px ${y}px`;
  const stamp = document.createElement("span");
  stamp.className = "mastery-stamp";
  stamp.lang = "zh-Hans";
  stamp.textContent = "熟";
  stamp.style.left = `${x}px`;
  stamp.style.top = `${y}px`;
  copy.append(stamp);

  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    copy.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], REDUCED_MOTION_MS)
      .onfinish = () => copy.remove();
    return;
  }

  stamp.animate(
    [{ opacity: 0, scale: 2.2 }, { opacity: 1, scale: 1 }],
    { duration: LANDS_MS, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
  );
  const still = "translate(0px, 0px) scale(1)";
  const landing = LANDS_MS / STAMP_MS;
  copy.animate(
    [
      { transform: copy.style.transform || still, easing: "ease-out" },
      { transform: still, offset: landing },
      // The stamp presses it down.
      { transform: "translate(0px, 0px) scale(0.975)", offset: landing + 0.11 },
      { transform: still, offset: landing + 0.31 },
      { transform: still },
    ],
    { duration: STAMP_MS, fill: "forwards" },
  ).onfinish = () => {
    // Only now: the page may have scrolled to the next card since, and the tab with it.
    const goal = tab?.getBoundingClientRect();
    const away = goal
      ? `translate(${goal.left + goal.width / 2 - left - x}px, ${goal.top + goal.height / 2 - top - y}px)`
      : "translate(0px, 0px)";
    copy.animate(
      [
        { transform: still, opacity: 1, easing: "cubic-bezier(0.55, 0, 0.3, 1)" },
        { transform: `${away} scale(0.12)`, opacity: 1, offset: 0.86 },
        { transform: `${away} scale(0.06)`, opacity: 0 },
      ],
      { duration: FLIGHT_MS, fill: "forwards" },
    ).onfinish = () => copy.remove();
    tab?.animate([{ scale: 1 }, { scale: 1.14 }, { scale: 1 }], {
      delay: FLIGHT_MS * 0.75, duration: 260, easing: "ease-out",
    });
  };
}

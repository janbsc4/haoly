import { readFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initLandingMotion } from "../src/lib/landingMotion";

const VIEWPORT = 800;
let reducedMotion: boolean;
let scrollIntoView: (...elements: HTMLElement[]) => void;
let animations: { keyframes: Keyframe[]; cancel: ReturnType<typeof vi.fn>; onfinish?: () => void }[];

function place(selector: string, top: number): HTMLElement {
  const element = document.querySelector<HTMLElement>(selector)!;
  element.getBoundingClientRect = () => ({ top }) as DOMRect;
  return element;
}

beforeEach(() => {
  reducedMotion = false;
  animations = [];
  vi.stubGlobal("innerHeight", VIEWPORT);
  vi.stubGlobal("matchMedia", () => ({ matches: reducedMotion }));
  vi.stubGlobal("IntersectionObserver", class {
    observe = vi.fn();
    unobserve = vi.fn();
    constructor(callback: (entries: unknown[]) => void) {
      scrollIntoView = (...targets) => callback.call(this, targets.map((target) => ({ target, isIntersecting: true })));
    }
  });
  document.body.innerHTML = `
    <p id="visible" data-reveal></p>
    <p id="first" data-reveal></p>
    <p id="second" data-reveal></p>
    <details><summary>Really free?</summary><p>Yes.</p></details>`;
  const details = document.querySelector("details")!;
  Object.defineProperty(details, "offsetHeight", { get: () => (details.open ? 200 : 64) });
  details.animate = ((keyframes: Keyframe[]) => {
    const animation = { keyframes, cancel: vi.fn() };
    animations.push(animation);
    return animation;
  }) as unknown as typeof details.animate;
  place("#visible", 100);
  place("#first", VIEWPORT + 100);
  place("#second", VIEWPORT + 100);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const element = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const heights = () => animations.at(-1)!.keyframes.map((frame) => frame.height);

describe("scroll reveals", () => {
  it("hides only what starts below the fold, so nothing already on screen blinks", () => {
    initLandingMotion();
    expect(element("#visible").dataset.reveal).toBe("");
    expect(element("#first").dataset.reveal).toBe("waiting");
  });

  it("deals elements that arrive together one after another", () => {
    initLandingMotion();
    scrollIntoView(element("#first"), element("#second"));
    expect(element("#first").dataset.reveal).toBe("shown");
    expect(element("#first").style.getPropertyValue("--reveal-order")).toBe("0");
    expect(element("#second").style.getPropertyValue("--reveal-order")).toBe("1");
  });

  it("leaves everything visible for people who prefer reduced motion", () => {
    reducedMotion = true;
    initLandingMotion();
    expect(element("#first").dataset.reveal).toBe("");
  });
});

describe("folds", () => {
  const details = () => document.querySelector("details")!;
  const click = () => document.querySelector("summary")!.click();

  it("slides open from the folded to the full height", () => {
    initLandingMotion();
    click();
    expect(heights()).toEqual(["64px", "200px"]);
    expect(details().open).toBe(true);
  });

  it("keeps the answer rendered while it slides shut, then closes it", () => {
    details().open = true;
    initLandingMotion();
    click();
    expect(heights()).toEqual(["200px", "64px"]);
    expect(details().open).toBe(true);
    expect(details()).toHaveAttribute("data-closing");
    animations[0].onfinish!();
    expect(details().open).toBe(false);
    expect(details()).not.toHaveAttribute("data-closing");
  });

  it("turns around when clicked again halfway", () => {
    details().open = true;
    initLandingMotion();
    click();
    click();
    expect(animations[0].cancel).toHaveBeenCalled();
    expect(details()).not.toHaveAttribute("data-closing");
    animations[1].onfinish!();
    expect(details().open).toBe(true);
  });

  it("opens at once, natively, for people who prefer reduced motion", () => {
    reducedMotion = true;
    initLandingMotion();
    click();
    expect(animations).toHaveLength(0);
    expect(details().open).toBe(true);
  });
});

it("stops every landing animation and transition under reduced motion", () => {
  const reduced = readFileSync("src/styles/landing.css", "utf8").split("@media (prefers-reduced-motion: reduce)")[1];
  expect(reduced).toContain("*, *::before, *::after { animation: none !important; transition: none !important; }");
});

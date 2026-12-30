import { chimeSamples, SAMPLES_PER_SECOND } from "../src/lib/chime";
import { playMasteryMoment } from "../src/lib/masteryMoment";

const started = vi.fn();

function stubAudio() {
  const node = () => ({ connect: vi.fn(), start: started, buffer: null });
  vi.stubGlobal("AudioContext", class {
    sampleRate = 8000;
    destination = {};
    createBuffer = () => ({ copyToChannel: vi.fn() });
    createBufferSource = node;
    resume = () => Promise.resolve();
  });
}

function studyCard({ animates = true } = {}) {
  document.body.innerHTML = `<button id="tab"></button><article class="study-card"><h2>你好</h2></article>`;
  const card = document.querySelector<HTMLElement>(".study-card")!;
  const flights: Array<{ onfinish?: () => void }> = [];
  const animate = vi.fn<(frames: unknown) => Animation>(() => {
    const flight = {};
    flights.push(flight);
    return flight as Animation;
  });
  if (animates) HTMLElement.prototype.animate = animate;
  return { card, tab: document.getElementById("tab"), flights, animate, copy: () => document.querySelector(".is-mastered") };
}

describe("the moment a card is mastered", () => {
  beforeEach(() => {
    started.mockClear();
    stubAudio();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });

  it("stamps a copy of the card, which nobody can press or hear read, and leaves nothing behind", () => {
    const { card, tab, flights, copy } = studyCard();
    playMasteryMoment({ card, tab, muted: false });
    expect(copy()).toHaveTextContent("你好熟");
    expect(copy()).toHaveProperty("inert", true);
    expect(card).toHaveTextContent(/^你好$/);
    expect(started).toHaveBeenCalledOnce();
    for (const flight of flights) flight.onfinish?.();
    expect(copy()).toBeNull();
  });

  it("goes on with the card that a swipe has moved away, without the mark of the swipe", () => {
    const { card, tab, copy } = studyCard();
    const leaving = card.cloneNode(true) as HTMLElement;
    leaving.innerHTML += `<div class="swipe-mark">Got it</div>`;
    card.after(leaving);
    playMasteryMoment({ card, leaving, tab, muted: false });
    expect(copy()).toBe(leaving);
    expect(document.querySelector(".swipe-mark")).toBeNull();
  });

  it("flies to where the tab is once the page has scrolled to the next card", () => {
    const { card, tab, flights, animate } = studyCard();
    const at = vi.spyOn(tab!, "getBoundingClientRect");
    at.mockReturnValue(new DOMRect(100, -60, 80, 20));
    playMasteryMoment({ card, tab, muted: false });
    at.mockReturnValue(new DOMRect(100, 0, 80, 20));
    for (const flight of flights) flight.onfinish?.();
    const flown = animate.mock.calls.map(([frames]) => JSON.stringify(frames)).join();
    expect(flown).toContain("translate(140px, ");
    expect(flown).not.toContain("px, -");
  });

  it("is silent when pronunciation is muted", () => {
    const { card, tab } = studyCard();
    playMasteryMoment({ card, tab, muted: true });
    expect(started).not.toHaveBeenCalled();
  });

  it("only makes its sound where nothing can be animated", () => {
    const { card, tab, copy } = studyCard({ animates: false });
    playMasteryMoment({ card, tab, muted: false });
    expect(started).toHaveBeenCalledOnce();
    expect(copy()).toBeNull();
  });
});

describe("the chime", () => {
  it("starts and ends in silence and never gets too loud to play", () => {
    const samples = chimeSamples();
    expect(samples).toHaveLength(1.1 * SAMPLES_PER_SECOND);
    expect(samples[0]).toBe(0);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001);
    const loudest = Math.max(...samples.map(Math.abs));
    expect(loudest).toBeGreaterThan(0.1);
    expect(loudest).toBeLessThan(0.6);
  });
});

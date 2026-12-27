import { render, screen, waitFor } from "@testing-library/react";
import { act } from "react";

import FlashcardApp from "../src/components/FlashcardApp";
import { unitKey } from "../src/lib/study";
import type { Flashcard } from "../src/types";

const card: Flashcard = {
  id: "FC001", tipo: "palabra", tema: "saludos", hanzi: "你好", pinyin: "nǐ hǎo",
  espanol: "hola", explicacion: "Un saludo básico.",
  ejemplo_hanzi: "你好！", ejemplo_pinyin: "Nǐ hǎo!", ejemplo_espanol: "¡Hola!",
  pagina: "1", etiquetas: "saludo", nombres_propios: "",
  ingles: "", explicacion_ingles: "", ejemplo_ingles: "", etiquetas_ingles: "",
};
const cards = [card, { ...card, id: "FC002", hanzi: "再见", pinyin: "zàijiàn", espanol: "adiós" }];
const PROGRESS_KEY = "yuwenke:guest-progress:v1";

let time = 0;

function send(type: string, target: Element, init: object) {
  const event = new (type === "wheel" ? WheelEvent : PointerEvent)(type, { bubbles: true, cancelable: true, ...init });
  // jsdom stamps events with the real time; swipes depend on it.
  Object.defineProperty(event, "timeStamp", { value: time });
  act(() => void target.dispatchEvent(event));
  return event;
}

/** Drags from the middle of the card in steps 16 ms apart, then rests before letting go. */
function drag(target: Element, x: number, y = 0, { from = 400, end = "pointerup", pointerType = "touch" } = {}) {
  const pointer = { pointerId: 1, pointerType, isPrimary: true };
  send("pointerdown", target, { ...pointer, clientX: from, clientY: 300 });
  for (let step = 1; step <= 10; step += 1) {
    time += 16;
    send("pointermove", target, { ...pointer, clientX: from + (x * step) / 10, clientY: 300 + (y * step) / 10 });
  }
  time += 500;
  if (end) send(end, target, { ...pointer, clientX: from + x, clientY: 300 + y });
}

function scrollSideways(target: Element, deltaX: number, events: number, init = {}) {
  return Array.from({ length: events }, () => {
    time += 16;
    return send("wheel", target, { deltaX, deltaY: 0, ...init });
  });
}

async function openStudy() {
  const { container } = render(
    <FlashcardApp
      cards={cards}
      packs={[{
        id: "CP001", title: { es: "Cartas", en: "Cards" }, description: { es: "", en: "" }, mark: "文", theme: "cinnabar",
      }]}
      packIdByCardId={{ FC001: "CP001", FC002: "CP001" }}
    />,
  );
  await screen.findByRole("button", { name: /Mostrar respuesta/ });
  // The gestures load after the card.
  await waitFor(() => expect(container.querySelector<HTMLElement>(".session-panel")!.style.touchAction).toContain("pan-y"));
  return {
    card: () => container.querySelector<HTMLElement>(".study-card")!,
    isRevealed: () => container.querySelector(".card-answer") !== null,
    position: () => screen.getByRole("progressbar").getAttribute("aria-valuenow"),
    mark: () => container.querySelector<HTMLElement>(".swipe-mark"),
    saved: () => window.localStorage.getItem(PROGRESS_KEY) ?? "",
  };
}

beforeEach(() => {
  time = 10_000;
});

describe("swiping the study card with a finger", () => {
  it("reveals with a swipe to either side, then answers Got it to the right and Missed it to the left", async () => {
    const study = await openStudy();
    drag(study.card(), 150);
    expect(study.isRevealed()).toBe(true);
    expect(study.position()).toBe("1");
    drag(study.card(), 150);
    expect(study.position()).toBe("2");
    expect(study.isRevealed()).toBe(false);
    await waitFor(() => expect(study.saved()).toContain('"streak":1'));

    drag(study.card(), -150);
    expect(study.isRevealed()).toBe(true);
    drag(study.card(), -150);
    expect(study.position()).toBe("3");
    await waitFor(() => expect(study.saved()).toContain('"lapses":1'));
  });

  it("lets the learner play with the question, and reveals only when the finger leaves far enough out", async () => {
    const study = await openStudy();
    drag(study.card(), 380, 0, { end: "" });
    expect(study.isRevealed()).toBe(false);
    expect(study.card().style.transform).toContain("translateX(");
    expect(study.mark()).toHaveTextContent("Mostrar respuesta");
    // Back to where it started.
    const pointer = { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 400, clientY: 300 };
    send("pointermove", study.card(), pointer);
    time += 500;
    send("pointerup", study.card(), pointer);
    expect(study.isRevealed()).toBe(false);
    expect(study.card().style.transform).toBe("");

    drag(study.card(), 380);
    expect(study.isRevealed()).toBe(true);
    expect(study.position()).toBe("1");
    expect(study.mark()).toBeNull();
  });

  it("names the answer while the card moves, and puts everything back when it did not go far enough", async () => {
    const study = await openStudy();
    drag(study.card(), 150);
    drag(study.card(), 100, 0, { end: "" });
    expect(study.mark()).toHaveTextContent("La sabía");
    expect(study.card().style.transform).toContain("translateX");
    send("pointerup", study.card(), { pointerId: 1, isPrimary: true });
    expect(study.mark()).toBeNull();
    expect(study.card().style.transform).toBe("");
    expect(study.position()).toBe("1");
  });

  it("leaves scrolling, the phone's back gesture and the mouse alone", async () => {
    const study = await openStudy();
    drag(study.card(), 100, 200);
    drag(study.card(), 200, 0, { from: 10 });
    drag(study.card(), 200, 0, { pointerType: "mouse" });
    expect(study.isRevealed()).toBe(false);
  });

  it("does not answer when the browser takes the touch over", async () => {
    const study = await openStudy();
    drag(study.card(), 150);
    drag(study.card(), 200, 0, { end: "pointercancel" });
    expect(study.position()).toBe("1");
    expect(study.card().style.transform).toBe("");
  });

  it("does not answer the next card when a button answered during the swipe", async () => {
    const study = await openStudy();
    drag(study.card(), 150);
    drag(study.card(), 200, 0, { end: "" });
    act(() => screen.getByRole("button", { name: /La sabía/ }).click());
    expect(study.position()).toBe("2");
    send("pointerup", study.card(), { pointerId: 1, isPrimary: true });
    expect(study.position()).toBe("2");
    expect(study.card().style.transform).toBe("");
  });

  it("offers only Continue, to the right, where there is no Missed it", async () => {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify({
      schemaVersion: 1,
      entries: {
        [unitKey("FC001", "hanzi-es")]: {
          cardId: "FC001", direction: "hanzi-es", status: "known",
          clientUpdatedAt: Date.now(), serverUpdatedAt: null, schemaVersion: 1,
        },
      },
    }));
    const study = await openStudy();
    act(() => screen.getByRole("button", { name: /^Dominadas/ }).click());
    await waitFor(() => expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "1"));
    drag(study.card(), 150);
    drag(study.card(), -300);
    expect(study.isRevealed()).toBe(true);
    drag(study.card(), 150);
    expect(study.isRevealed()).toBe(false);
    expect(study.saved()).toContain("known");
  });
});

describe("swiping the study card on a trackpad", () => {
  it("counts one step per swipe, however long its momentum lasts", async () => {
    const study = await openStudy();
    const events = scrollSideways(study.card(), -20, 60);
    expect(study.isRevealed()).toBe(true);
    expect(study.position()).toBe("1");
    expect(events.every((event) => event.defaultPrevented), "the browser would go back a page").toBe(true);

    time += 200;
    scrollSideways(study.card(), -20, 60);
    expect(study.position()).toBe("2");
    expect(study.isRevealed()).toBe(false);
  });

  it("leaves scrolling and zooming alone", async () => {
    const study = await openStudy();
    time += 200;
    const zooming = scrollSideways(study.card(), -20, 20, { ctrlKey: true });
    time += 200;
    const scrolling = scrollSideways(study.card(), -5, 20, { deltaY: 30 });
    expect(study.isRevealed()).toBe(false);
    expect([...zooming, ...scrolling].some((event) => event.defaultPrevented)).toBe(false);
  });
});

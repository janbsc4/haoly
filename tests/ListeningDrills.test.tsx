import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FlashcardApp from "../src/components/FlashcardApp";
import type { Flashcard } from "../src/types";

class FakeUtterance {
  lang = "";
  rate = 1;
  voice: SpeechSynthesisVoice | null = null;

  constructor(public text: string) {}
}

const chineseVoice: SpeechSynthesisVoice = {
  default: false,
  lang: "zh-CN",
  localService: true,
  name: "Tingting",
  voiceURI: "tingting",
};

function stubSpeech(voices: SpeechSynthesisVoice[] = [chineseVoice]) {
  const speech = {
    getVoices: vi.fn(() => voices),
    cancel: vi.fn(),
    speak: vi.fn(),
    addEventListener: vi.fn(),
  };
  Object.defineProperty(globalThis, "speechSynthesis", { configurable: true, value: speech });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { configurable: true, value: FakeUtterance });
  return speech;
}

function removeSpeech() {
  delete (globalThis as { speechSynthesis?: unknown }).speechSynthesis;
  delete (globalThis as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
}

function card(id: string, hanzi: string, pinyin: string, espanol: string): Flashcard {
  return {
    id,
    tipo: "palabra",
    tema: "saludos",
    hanzi,
    pinyin,
    espanol,
    explicacion: "",
    ejemplo_hanzi: "",
    ejemplo_pinyin: "",
    ejemplo_espanol: "",
    pagina: "1",
    etiquetas: "",
    nombres_propios: "",
    ingles: `${espanol} (en)`,
    explicacion_ingles: "",
    ejemplo_ingles: "",
    etiquetas_ingles: "",
  };
}

const nihao = card("FC001", "你好", "nǐ hǎo", "hola");
const meaningCards = [
  nihao,
  card("FC002", "谢谢", "xièxie", "gracias"),
  card("FC003", "妈", "mā", "mamá"),
  card("FC004", "老师", "lǎoshī", "profesor"),
];

function renderApp(cards: Flashcard[]) {
  return render(
    <FlashcardApp
      cards={cards}
      packs={[{
        id: "CP001",
        title: { es: "Cartas", en: "Cards" },
        description: { es: "Para practicar.", en: "For practice." },
        mark: "文",
        theme: "cinnabar",
      }]}
      packIdByCardId={Object.fromEntries(cards.map((item) => [item.id, "CP001"]))}
    />,
  );
}

const spoken = (speech: ReturnType<typeof stubSpeech>) =>
  speech.speak.mock.calls.map(([utterance]) => (utterance as FakeUtterance).text);

async function openListen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /Escucha/ }));
  return screen.findByRole("region", { name: "Escucha" });
}

describe("Listen tab", () => {
  beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeSpeech();
  });

  it("plays a word from the open packs and checks the tones picked for it", async () => {
    const speech = stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);

    const panel = await openListen(user);

    expect(within(panel).getByText("¿Qué tonos oyes?")).toBeInTheDocument();
    expect(spoken(speech)).toEqual(["你好"]);
    expect(within(panel).getByText("ni")).toBeInTheDocument();
    expect(within(panel).getByText("hao")).toBeInTheDocument();

    await user.keyboard("3");
    expect(within(panel).getByText("nǐ")).toBeInTheDocument();
    await user.keyboard("3");

    expect(within(panel).getByRole("status")).toHaveTextContent("¡Bien!");
    expect(within(panel).getByText("你好")).toBeInTheDocument();
    expect(within(panel).getByText("hola")).toBeInTheDocument();
    expect(within(panel).getByText(/Se pronuncia ní hǎo/)).toBeInTheDocument();
    // A right answer moves on without replaying the word.
    expect(spoken(speech)).toEqual(["你好"]);

    await user.click(within(panel).getByRole("button", { name: /Ver resultado/ }));
    expect(within(panel).getByRole("heading", { name: "1 de 1 bien" })).toBeInTheDocument();
    expect(within(panel).getByText("Las has acertado todas.")).toBeInTheDocument();
  });

  it("accepts the tones as heard, lets the learner clear a tone, and replays the word after a miss", async () => {
    const speech = stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    await user.click(within(panel).getByRole("button", { name: "Cuarto tono" }));
    await user.click(within(panel).getByRole("button", { name: "Borrar el último tono" }));
    await user.click(within(panel).getByRole("button", { name: "Segundo tono" }));
    await user.click(within(panel).getByRole("button", { name: "Tercer tono" }));
    expect(within(panel).getByRole("status")).toHaveTextContent("¡Bien!");

    await user.click(within(panel).getByRole("button", { name: /Ver resultado/ }));
    await user.click(within(panel).getByRole("button", { name: "Otra ronda" }));
    await user.keyboard("14");

    expect(within(panel).getByRole("status")).toHaveTextContent("Casi.");
    expect(spoken(speech)).toEqual(["你好", "你好", "你好"]);
    await user.keyboard(" ");
    expect(within(panel).getByRole("heading", { name: "0 de 1 bien" })).toBeInTheDocument();
    expect(within(panel).getByText("Para repasar")).toBeInTheDocument();
    expect(within(panel).getByText("nǐ hǎo")).toBeInTheDocument();
  });

  it("takes one tone per key press, even when a number key is held down", async () => {
    stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    fireEvent.keyDown(window, { key: "3" });
    fireEvent.keyDown(window, { key: "3", repeat: true });
    fireEvent.keyDown(window, { key: "3", repeat: true });

    expect(within(panel).getByText("nǐ")).toBeInTheDocument();
    expect(within(panel).getByText("hao")).toBeInTheDocument();
    expect(within(panel).getByRole("status")).toHaveTextContent("");
  });

  it("replays the word more slowly on request", async () => {
    const speech = stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    await user.click(within(panel).getByRole("button", { name: "Más despacio" }));

    const last = speech.speak.mock.calls.at(-1)?.[0] as FakeUtterance;
    expect(last.text).toBe("你好");
    expect(last.rate).toBeLessThan(1);
  });

  it("asks which pinyin was heard, with tone variants as the wrong options", async () => {
    stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    await user.click(within(panel).getByRole("button", { name: "Pinyin" }));
    expect(within(panel).getByText("¿Qué pinyin oyes?")).toBeInTheDocument();
    const options = within(within(panel).getByRole("group", { name: "Opciones" })).getAllByRole("button");
    expect(options).toHaveLength(4);
    // The form said aloud is what the learner hears, so it is never a wrong option.
    expect(options.map((option) => option.querySelector("span")?.textContent)).not.toContain("ní hǎo");

    await user.click(within(panel).getByRole("button", { name: /^nǐ hǎo/ }));
    expect(within(panel).getByRole("status")).toHaveTextContent("¡Bien!");
    expect(within(panel).getByRole("button", { name: /^nǐ hǎo/ })).toHaveClass("is-correct");
  });

  it("asks what the word means and shows the right meaning after a wrong pick", async () => {
    const speech = stubSpeech();
    const user = userEvent.setup();
    renderApp(meaningCards);
    const panel = await openListen(user);

    await user.click(within(panel).getByRole("button", { name: "Significado" }));
    const heard = spoken(speech).at(-1);
    const answer = meaningCards.find((item) => item.hanzi === heard)?.espanol;
    const options = within(within(panel).getByRole("group", { name: "Opciones" })).getAllByRole("button");
    const wrong = options.find((option) => !option.textContent?.startsWith(answer ?? ""));
    expect(options).toHaveLength(4);

    await user.click(wrong as HTMLElement);

    expect(within(panel).getByRole("status")).toHaveTextContent("Casi.");
    expect(wrong).toHaveClass("is-wrong");
    expect(within(panel).getByRole("button", { name: new RegExp(`^${answer}`) })).toHaveClass("is-correct");
    expect(within(panel).getByText("1 de 4")).toBeInTheDocument();
  });

  it("offers to turn pronunciation back on when it is muted", async () => {
    window.localStorage.setItem("yuwenke:tts-muted:v1", "1");
    const speech = stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    expect(speech.speak).not.toHaveBeenCalled();
    await user.click(within(panel).getByRole("button", { name: "Activar pronunciación" }));

    await waitFor(() => expect(spoken(speech)).toEqual(["你好"]));
    expect(within(panel).getByText("¿Qué tonos oyes?")).toBeInTheDocument();
  });

  it("explains when the browser cannot speak", async () => {
    removeSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    expect(within(panel).getByText(/no puede reproducir voz/)).toBeInTheDocument();
  });

  it("points to voice settings when the device has no Chinese voice", async () => {
    stubSpeech([]);
    const user = userEvent.setup();
    renderApp([nihao]);
    const panel = await openListen(user);

    await user.click(within(panel).getByRole("button", { name: "Ajustes de voz" }));
    expect(await screen.findByRole("dialog", { name: "Voz de pronunciación" })).toBeInTheDocument();
  });

  it("keeps Study's keyboard shortcuts out of the way and returns to Study from its tab", async () => {
    stubSpeech();
    const user = userEvent.setup();
    renderApp([nihao]);
    await openListen(user);

    await user.keyboard("3");
    expect(screen.queryByRole("region", { name: /Respuesta/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Estudiar/ }));
    expect(screen.queryByRole("region", { name: "Escucha" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Escucha/ })).not.toHaveAttribute("aria-current");
  });
});

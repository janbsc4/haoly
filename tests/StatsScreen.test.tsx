import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import FlashcardApp from "../src/components/FlashcardApp";
import { localProgress } from "../src/lib/localProgress";
import { localStudyDays } from "../src/lib/localStudyDays";
import { addDays, localDay, studyDayKey } from "../src/lib/studyDays";
import type { CardPack, Flashcard, ProgressMap, StudyDay, StudyDayMap } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;

const cards: Flashcard[] = ["FC001", "FC002", "FC003"].map((id) => ({
  id, tipo: "palabra" as const, tema: "saludos", hanzi: "你好", pinyin: "nǐ hǎo", espanol: "hola", explicacion: "",
  ejemplo_hanzi: "", ejemplo_pinyin: "", ejemplo_espanol: "", pagina: "1", etiquetas: "", nombres_propios: "",
  ingles: "hello", explicacion_ingles: "", ejemplo_ingles: "", etiquetas_ingles: "",
}));

const packs: CardPack[] = [
  { id: "CP001", title: { es: "Primeros pasos", en: "First steps" }, description: { es: "", en: "" }, mark: "启", theme: "cinnabar" },
  { id: "CP002", title: { es: "Saludos", en: "Greetings" }, description: { es: "", en: "" }, mark: "礼", theme: "amber" },
];

function save(known: string[], learning: string[], daysAgo: number) {
  const entry = (key: string, status: "known" | "learning") => {
    const [cardId, direction] = key.split("::");
    return [key, {
      cardId, direction, status, clientUpdatedAt: Date.now() - daysAgo * DAY, serverUpdatedAt: null, resetAt: 0,
      schemaVersion: 2,
    }];
  };
  localProgress.writeGuest(Object.fromEntries([
    ...known.map((key) => entry(key, "known")), ...learning.map((key) => entry(key, "learning")),
  ]) as ProgressMap);
}

function studied(ago: number, counts: Partial<StudyDay>): StudyDayMap {
  const day = addDays(localDay(Date.now()), -ago);
  return {
    [studyDayKey(day, counts.source ?? "thisbrowser1")]: {
      day, source: "thisbrowser1", answered: 0, missed: 0, recalled: 0, mastered: 0, learning: 0,
      clientUpdatedAt: Date.now() - ago * DAY, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2, ...counts,
    },
  };
}

async function openStats() {
  const user = userEvent.setup();
  render(
    <FlashcardApp
      cards={cards} packs={packs} packIdByCardId={{ FC001: "CP001", FC002: "CP001", FC003: "CP002" }} initialLocale="en"
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Open account menu" }));
  await user.click(screen.getByRole("menuitem", { name: /^Your progress/ }));
  await screen.findByRole("heading", { level: 1, name: "Your progress" });
  return user;
}

const cell = (table: HTMLElement, row: string) =>
  within(within(table).getByRole("rowheader", { name: row }).closest("tr")!).getAllByRole("cell").map((item) => item.textContent);

describe("stats screen", () => {
  it("shows progress, answers, memory and packs from saved days", async () => {
    save(["FC001::hanzi-meaning", "FC001::meaning-hanzi", "FC003::hanzi-meaning"], ["FC002::hanzi-meaning"], 0);
    localStudyDays.writeGuest({
      ...studied(12, { answered: 10, missed: 6, recalled: 4, mastered: 1, learning: 1 }),
      ...studied(2, { answered: 8, missed: 1, recalled: 7, mastered: 2, learning: 2 }),
    });
    const user = await openStats();

    expect(screen.getByRole("heading", { name: "You know 3 cards, all of them mastered in 4 weeks" })).toBeVisible();
    expect(screen.getByRole("button", { name: "4 weeks" })).toHaveAttribute("aria-pressed", "true");
    const answered = screen.getByRole("region", { name: "Cards you answered" });
    expect(answered).toHaveTextContent("8 answers this week.");
    expect(cell(within(answered).getByRole("table"), "this week")).toEqual(["8"]);
    expect(screen.getByRole("region", { name: "Cards you remembered" })).toHaveTextContent("Up from 40% to 88% in 4 weeks.");
    const packList = screen.getByRole("region", { name: "Your packs" });
    expect(packList).toHaveTextContent("2 on the way.");
    // Two of the four sides of FC001 and FC002, and one of FC003's two; neither pack is ahead, so they keep their order.
    expect(within(packList).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "启First steps2 of 4", "礼Greetings1 of 2",
    ]);

    await user.click(screen.getByRole("button", { name: "3 months" }));
    expect(screen.getByRole("heading", { name: "You know 3 cards, all of them mastered in 3 months" })).toBeVisible();
    // Everything on show was recorded.
    expect(screen.queryByText(/estimate/)).not.toBeInTheDocument();
  });

  it("names the week under the pointer", async () => {
    save(["FC001::hanzi-meaning"], [], 0);
    localStudyDays.writeGuest({ ...studied(9, { answered: 1, recalled: 1, mastered: 1 }) });
    await openStats();
    const answered = screen.getByRole("region", { name: "Cards you answered" });
    const chart = answered.querySelector("svg")!;
    expect(answered).toHaveTextContent("0 answers this week.");
    // 340 wide without layout, so the third of four weeks starts at 170.
    fireEvent.pointerMove(chart, { clientX: 200 });
    expect(answered).toHaveTextContent(/1 answer in the week to/);
    fireEvent.pointerLeave(chart);
    expect(answered).toHaveTextContent("0 answers this week.");
  });

  it("says that the past is an estimate, and what will appear, before any day was recorded", async () => {
    save(["FC001::hanzi-meaning", "FC001::meaning-hanzi", "FC002::hanzi-meaning", "FC002::meaning-hanzi"], [], 40);
    await openStats();
    expect(screen.getByRole("button", { name: "3 months" })).toHaveAttribute("aria-pressed", "true");
    // An estimate cannot tell that all four are new, so the headline does not say it.
    expect(screen.getByRole("heading", { name: "You know 4 cards" })).toBeVisible();
    expect(screen.getByText(/Anything earlier is an estimate from your saved cards/)).toBeVisible();
    expect(screen.getByText("Your answers count from today. Your first week will show here.")).toBeVisible();
    expect(screen.getByText("Answer a few cards to see how many you remember.")).toBeVisible();
    expect(screen.getByRole("region", { name: "Your packs" })).toHaveTextContent("1 finished.");
    expect(screen.getByText("All 4")).toBeVisible();
  });

  it("says about how many are new when the past is an estimate", async () => {
    save(["FC001::hanzi-meaning", "FC001::meaning-hanzi", "FC002::hanzi-meaning"], [], 0);
    localStudyDays.writeGuest({
      ...studied(29, { source: "estimate", mastered: 1 }),
      ...studied(3, { answered: 5, recalled: 5, mastered: 3 }),
    });
    await openStats();
    // The first range reaches back to the first card.
    expect(screen.getByRole("heading", { name: "You know 3 cards" })).toBeVisible();
    await userEvent.setup().click(screen.getByRole("button", { name: "4 weeks" }));
    expect(screen.getByRole("heading", { name: "You know 3 cards, about 2 more than 4 weeks ago" })).toBeVisible();
  });

  it("counts an answer given in Study", async () => {
    const user = userEvent.setup();
    render(<FlashcardApp cards={cards} packs={packs} packIdByCardId={{ FC001: "CP001", FC002: "CP001", FC003: "CP002" }} initialLocale="en" />);
    await user.click(await screen.findByRole("button", { name: /Show answer/ }));
    await user.click(screen.getByRole("button", { name: /Got it/ }));
    await user.click(screen.getByRole("button", { name: "Open account menu" }));
    // Nothing is mastered yet, so the menu does not mention it.
    await user.click(screen.getByRole("menuitem", { name: "Your progress" }));
    expect(await screen.findByRole("heading", { name: "You're learning 1 card" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Cards you answered" })).toHaveTextContent("1 answer this week.");
  });

  it("opens from the icon in the study toolbar and returns to the cards", async () => {
    const user = userEvent.setup();
    render(<FlashcardApp cards={cards} packs={packs} packIdByCardId={{ FC001: "CP001", FC002: "CP001", FC003: "CP002" }} initialLocale="en" />);
    await screen.findByRole("button", { name: /Show answer/ });
    await user.click(screen.getByRole("button", { name: "Your progress" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your progress" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Your progress" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back to Study" }));
    expect(await screen.findByRole("button", { name: /Show answer/ })).toBeVisible();
  });

  it("invites a new learner to study", async () => {
    const user = await openStats();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Your progress starts with the first card" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Back to Study" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Study" })).toBeVisible();
  });
});

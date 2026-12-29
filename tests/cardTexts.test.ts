import { loadFlashcards } from "../src/data/loadFlashcards";
import { cardsInOnly, cardTexts, hasCardTexts, loadCardTexts } from "../src/lib/cardTexts";
import { localizedCardContent } from "../src/lib/locale";
import type { Locale } from "../src/types";

const cards = loadFlashcards();

afterEach(() => vi.unstubAllGlobals());

const serve = (texts: unknown, ok = true) => {
  const fetched = vi.fn<(url: string) => Promise<unknown>>(async () => ({ ok, json: async () => structuredClone(texts) }));
  vi.stubGlobal("fetch", fetched);
  return fetched;
};

describe("the cards' texts in one language", () => {
  it.each([["es", "en"], ["en", "es"]] as Array<[Locale, Locale]>)(
    "puts only %s on the page, and %s comes back complete",
    async (locale, other) => {
      const page = cardsInOnly(locale, cards);
      expect(page.map((card) => localizedCardContent(card, locale)))
        .toEqual(cards.map((card) => localizedCardContent(card, locale)));
      expect(new Set(page.flatMap((card) => Object.values(localizedCardContent(card, other))))).toEqual(new Set([""]));

      const fetched = serve(cardTexts(cards, other));
      expect(await loadCardTexts(page, other)).toBe(true);
      expect(fetched).toHaveBeenCalledWith(`/study/${other}/cards.json`);
      expect(page).toEqual(cards);

      await loadCardTexts(page, other);
      expect(fetched).toHaveBeenCalledTimes(1);
    },
  );

  it("says when the texts are not there, and can try again", async () => {
    const page = cardsInOnly("es", cards);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await loadCardTexts(page, "en")).toBe(false);
    serve({}, false);
    expect(await loadCardTexts(page, "en")).toBe(false);
    // An older or newer version of the site can lack a card.
    serve(cardTexts(cards.slice(1), "en"));
    expect(await loadCardTexts(page, "en")).toBe(false);
    expect(hasCardTexts(page, "es")).toBe(true);

    serve(cardTexts(cards, "en"));
    expect(await loadCardTexts(page, "en")).toBe(true);
  });
});

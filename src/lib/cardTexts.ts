import type { Flashcard, Locale } from "../types";
import { localeUrl, localizedCardContent } from "./locale";

// The study page carries the cards in its own language only, because they are most of
// what it weighs. The other language comes from `cards.json` beside that language's page.

const FIELDS = {
  es: ["espanol", "explicacion", "ejemplo_espanol", "etiquetas"],
  en: ["ingles", "explicacion_ingles", "ejemplo_ingles", "etiquetas_ingles"],
} as const satisfies Record<Locale, ReadonlyArray<keyof Flashcard>>;

/** One language's fields of each card, in the order of `FIELDS`. */
export type CardTexts = Record<string, string[]>;

export function cardTexts(cards: readonly Flashcard[], locale: Locale): CardTexts {
  return Object.fromEntries(cards.map((card) => [card.id, FIELDS[locale].map((field) => card[field])]));
}

/** The cards without the texts of the other language. */
export function cardsInOnly(locale: Locale, cards: readonly Flashcard[]): Flashcard[] {
  const other = FIELDS[locale === "es" ? "en" : "es"];
  return cards.map((card) => ({ ...card, ...Object.fromEntries(other.map((field) => [field, ""])) }));
}

export function hasCardTexts(cards: readonly Flashcard[], locale: Locale): boolean {
  return cards.every((card) => localizedCardContent(card, locale).meaning !== "");
}

/**
 * Fills in the cards' texts in `locale`, and says whether they are all there now. It
 * changes the cards themselves, so that a session under way has the texts too and the
 * sync, which starts again for other cards, does not notice.
 */
export async function loadCardTexts(cards: readonly Flashcard[], locale: Locale): Promise<boolean> {
  if (hasCardTexts(cards, locale)) return true;
  try {
    const response = await fetch(`${localeUrl(locale)}cards.json`);
    if (!response.ok) return false;
    const texts = await response.json() as CardTexts;
    for (const card of cards) {
      FIELDS[locale].forEach((field, index) => {
        card[field] = texts[card.id]?.[index] ?? "";
      });
    }
  } catch {
    // Offline, most likely. The next try can work.
  }
  return hasCardTexts(cards, locale);
}

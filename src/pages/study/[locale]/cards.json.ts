import type { APIRoute } from "astro";

import { loadFlashcards } from "../../../data/loadFlashcards";
import { cardTexts } from "../../../lib/cardTexts";
import { SUPPORTED_LOCALES } from "../../../lib/locale";
import type { Locale } from "../../../types";

export function getStaticPaths() {
  return SUPPORTED_LOCALES.map((locale) => ({ params: { locale } }));
}

/** What the study page in the other language fetches to switch to this one. */
export const GET: APIRoute = ({ params }) =>
  Response.json(cardTexts(loadFlashcards(), params.locale as Locale));

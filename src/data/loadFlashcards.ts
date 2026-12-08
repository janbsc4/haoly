import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Papa from "papaparse";
import { z } from "zod";

import type { Flashcard } from "../types";

const EXPECTED_COLUMNS = [
  "id",
  "tipo",
  "tema",
  "hanzi",
  "pinyin",
  "espanol",
  "explicacion",
  "ejemplo_hanzi",
  "ejemplo_pinyin",
  "ejemplo_espanol",
  "pagina",
  "etiquetas",
  "ingles",
  "explicacion_ingles",
  "ejemplo_ingles",
  "etiquetas_ingles",
  "nombres_propios",
] as const;

const flashcardSchema = z.object({
  id: z.string().regex(/^FC\d{3}$/, "debe tener el formato FC001"),
  tipo: z.enum(["palabra", "frase", "concepto"]),
  tema: z.string().min(1),
  hanzi: z.string().min(1),
  pinyin: z.string().min(1),
  espanol: z.string().min(1),
  explicacion: z.string().min(1),
  ejemplo_hanzi: z.string(),
  ejemplo_pinyin: z.string(),
  ejemplo_espanol: z.string(),
  pagina: z.string().min(1),
  etiquetas: z.string(),
  ingles: z.string().min(1),
  explicacion_ingles: z.string().min(1),
  ejemplo_ingles: z.string().min(1),
  etiquetas_ingles: z.string().min(1),
  nombres_propios: z.string(),
});

export function parseFlashcardsCsv(csv: string): Flashcard[] {
  const result = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.replace(/^\uFEFF/, "").trim(),
  });

  if (result.errors.length > 0) {
    const details = result.errors
      .map((error) => `fila ${error.row ?? "?"}: ${error.message}`)
      .join("; ");
    throw new Error(`El CSV de tarjetas no se pudo analizar: ${details}`);
  }

  const fields = result.meta.fields ?? [];
  const missing = EXPECTED_COLUMNS.filter((column) => !fields.includes(column));
  const unexpected = fields.filter(
    (column) => !EXPECTED_COLUMNS.includes(column as (typeof EXPECTED_COLUMNS)[number]),
  );

  if (missing.length > 0 || unexpected.length > 0) {
    throw new Error(
      `Columnas del CSV inválidas. Faltan: ${missing.join(", ") || "ninguna"}. ` +
        `Sobran: ${unexpected.join(", ") || "ninguna"}.`,
    );
  }

  const cards = result.data.map((row, index) => {
    const parsed = flashcardSchema.safeParse(row);
    if (!parsed.success) {
      throw new Error(
        `Tarjeta inválida en la fila ${index + 2}: ${z.prettifyError(parsed.error)}`,
      );
    }
    return parsed.data;
  });

  const ids = new Set<string>();
  for (const card of cards) {
    if (ids.has(card.id)) {
      throw new Error(`ID de tarjeta duplicado: ${card.id}`);
    }
    ids.add(card.id);
  }

  if (cards.length === 0) {
    throw new Error("El CSV de tarjetas está vacío.");
  }

  for (const reversePrompt of REVERSE_PROMPTS) {
    validateReversePrompts(cards, reversePrompt);
  }

  return cards;
}

// Meaning-to-Hanzi cards show the meaning in the study language and expect
// one Hanzi answer, so each meaning must be unique and must not leak Hanzi.
const REVERSE_PROMPTS = [
  { field: "espanol", locale: "es", label: "española" },
  { field: "ingles", locale: "en", label: "inglesa" },
] as const;

function validateReversePrompts(
  cards: Flashcard[],
  { field, locale, label }: (typeof REVERSE_PROMPTS)[number],
): void {
  const firstCardByPrompt = new Map<string, Flashcard>();
  for (const card of cards) {
    if (card.tipo === "concepto") continue;
    const text = card[field];
    if (/\p{Script=Han}/u.test(text)) {
      throw new Error(
        `La tarjeta ${card.id} revela Hanzi en la pregunta inversa ${label}: ${text}`,
      );
    }

    const prompt = text
      .normalize("NFC")
      .toLocaleLowerCase(locale)
      .replace(/\s+/g, " ")
      .trim();
    const previous = firstCardByPrompt.get(prompt);
    if (previous && previous.hanzi !== card.hanzi) {
      throw new Error(
        `Pregunta inversa ${label} ambigua: ${previous.id}:${previous.hanzi} y ` +
          `${card.id}:${card.hanzi} comparten «${text}».`,
      );
    }
    firstCardByPrompt.set(prompt, card);
  }
}

export function loadFlashcards(): Flashcard[] {
  const path = resolve(process.cwd(), "chino_flashcards.csv");
  return parseFlashcardsCsv(readFileSync(path, "utf8"));
}

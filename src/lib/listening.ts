import type { Flashcard, Locale, PackIdByCardId } from "../types";
import { localizedCardContent } from "./locale";
import { shuffle } from "./study";
import { parsePinyin, spokenTones, writePinyin, type Syllable, type Tone } from "./tones";

/** Hear a word, then name its tones, pick its pinyin, or pick its meaning. */
export type DrillKind = "tones" | "pinyin" | "meaning";

export const DRILL_KINDS: readonly DrillKind[] = ["tones", "pinyin", "meaning"];
export const DRILL_ROUNDS = 10;
/** Longer phrases turn tone drills into a memory test, so tones and pinyin stop at four syllables. */
export const MAX_TONE_SYLLABLES = 4;
const CHOICES = 4;
const HAN = /\p{Script=Han}/gu;

export interface ListeningItem {
  card: Flashcard;
  /** What the voice reads: the first form when a card lists alternatives, as in 哪里／哪儿. */
  hanzi: string;
  pinyin: string;
  /** One per character, or null when the pinyin can't be lined up with the characters (Latin names, erhua). */
  syllables: Syllable[] | null;
}

interface RoundBase {
  item: ListeningItem;
}

export interface ToneRound extends RoundBase {
  kind: "tones";
  syllables: Syllable[];
  /** The tones as said aloud, after third-tone sandhi; either these or the written ones count as right. */
  spoken: Tone[];
}

export interface ChoiceRound extends RoundBase {
  kind: "pinyin" | "meaning";
  options: string[];
  answer: number;
}

export type DrillRound = ToneRound | ChoiceRound;

function firstForm(text: string): string {
  return text.split(/[／/]/)[0].trim();
}

export function listeningItem(card: Flashcard): ListeningItem {
  const hanzi = firstForm(card.hanzi);
  const pinyin = firstForm(card.pinyin);
  const parsed = parsePinyin(pinyin);
  const characters = hanzi.match(HAN)?.length ?? 0;
  return { card, hanzi, pinyin, syllables: parsed && parsed.length === characters ? parsed : null };
}

/**
 * A neutral tone only exists after another syllable; a particle said alone
 * (们, 吗, 的) comes out of speech synthesis with an arbitrary full tone, so
 * tone and pinyin rounds skip anything that starts on one.
 */
function suits(kind: DrillKind, item: ListeningItem): boolean {
  if (kind === "meaning") return true;
  const { syllables } = item;
  return syllables !== null && syllables.length <= MAX_TONE_SYLLABLES && syllables[0].tone !== 5;
}

/** A slot is right when it matches the tone as written or as said aloud (nǐ hǎo is said ní hǎo). */
export function toneResults(round: ToneRound, picks: readonly Tone[]): boolean[] {
  return round.syllables.map(
    (syllable, index) => picks[index] === syllable.tone || picks[index] === round.spoken[index],
  );
}

/**
 * Wrong options keep the syllables and change one tone, so only the ear can
 * tell them apart. A one-syllable word offers the four tones. The form said
 * aloud is never offered as wrong, since it is exactly what the learner hears.
 */
export function pinyinOptions(syllables: readonly Syllable[], random: () => number = Math.random): string[] {
  const written = syllables.map((syllable) => syllable.tone);
  const correct = writePinyin(syllables);
  const taken = new Set([correct, writePinyin(syllables, spokenTones(syllables))]);
  const variants = new Set<string>();
  syllables.forEach((syllable, index) => {
    // A word never starts on a neutral tone, and a lone syllable rarely has one.
    const canBeNeutral = syllables.length > 1 && syllable.joiner === "" && index > 0;
    for (const tone of [1, 2, 3, 4, 5] as Tone[]) {
      if (tone === syllable.tone || (tone === 5 && !canBeNeutral)) continue;
      const variant = writePinyin(syllables, written.map((own, at) => (at === index ? tone : own)));
      if (!taken.has(variant)) variants.add(variant);
    }
  });
  const distractors = shuffle([...variants], random).slice(0, CHOICES - 1);
  return shuffle([correct, ...distractors], random);
}

function normalizedMeaning(card: Flashcard, locale: Locale): string {
  return localizedCardContent(card, locale).meaning.trim().toLocaleLowerCase(locale);
}

/**
 * Wrong meanings come from other cards of the same type when possible, so a
 * sentence is never the only long option among single words.
 */
export function meaningOptions(
  item: ListeningItem,
  candidates: readonly ListeningItem[],
  locale: Locale,
  random: () => number = Math.random,
): string[] {
  const correct = localizedCardContent(item.card, locale).meaning;
  const used = new Set([normalizedMeaning(item.card, locale)]);
  const distractors: string[] = [];
  const sameTypeFirst = [
    ...shuffle(candidates.filter((other) => other.card.tipo === item.card.tipo), random),
    ...shuffle(candidates.filter((other) => other.card.tipo !== item.card.tipo), random),
  ];
  for (const other of sameTypeFirst) {
    if (distractors.length === CHOICES - 1) break;
    const meaning = normalizedMeaning(other.card, locale);
    if (other.hanzi === item.hanzi || meaning === "" || used.has(meaning)) continue;
    used.add(meaning);
    distractors.push(localizedCardContent(other.card, locale).meaning);
  }
  return shuffle([correct, ...distractors], random);
}

export interface DrillRequest {
  kind: DrillKind;
  cards: readonly Flashcard[];
  openPackIds: ReadonlySet<string>;
  packIdByCardId: PackIdByCardId;
  /** Cards the learner has already met in Study come first. */
  seenCardIds: ReadonlySet<string>;
  locale: Locale;
  rounds?: number;
  random?: () => number;
}

/**
 * Builds one listening session from the learner's Open Packs. Concept cards
 * test a rule, not a sound, so they never appear. Cards already met in Study
 * fill the session first; unseen cards from Open Packs make up the rest.
 */
export function buildDrill({
  kind,
  cards,
  openPackIds,
  packIdByCardId,
  seenCardIds,
  locale,
  rounds = DRILL_ROUNDS,
  random = Math.random,
}: DrillRequest): DrillRound[] {
  const items = cards.filter((card) => card.tipo !== "concepto").map(listeningItem);
  const open = items.filter((item) => openPackIds.has(packIdByCardId[item.card.id]));
  const eligible = open.filter((item) => suits(kind, item));
  const seen = shuffle(eligible.filter((item) => seenCardIds.has(item.card.id)), random);
  const unseen = shuffle(eligible.filter((item) => !seenCardIds.has(item.card.id)), random);
  const chosen = shuffle([...seen, ...unseen].slice(0, rounds), random);
  // A small first pack may not hold four distinct meanings; borrow from the rest.
  const meaningCandidates = new Set(open.map((item) => normalizedMeaning(item.card, locale))).size >= CHOICES
    ? open
    : items;

  return chosen.map((item): DrillRound => {
    // Tone and pinyin rounds only ever get items with syllables; see suits().
    const { syllables } = item;
    if (kind === "meaning" || !syllables) {
      const options = meaningOptions(item, meaningCandidates, locale, random);
      return { kind: "meaning", item, options, answer: options.indexOf(localizedCardContent(item.card, locale).meaning) };
    }
    if (kind === "tones") return { kind, item, syllables, spoken: spokenTones(syllables) };
    const options = pinyinOptions(syllables, random);
    return { kind, item, options, answer: options.indexOf(writePinyin(syllables)) };
  });
}

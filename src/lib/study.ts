import {
  CONCEPT_DIRECTION,
  NEUTRAL_STUDY_DIRECTIONS,
  type FavoriteEntry,
  type FavoriteMap,
  type CardPackState,
  type Filters,
  type Flashcard,
  type Locale,
  type NeutralDirection,
  type ProgressEntry,
  type ProgressMap,
  type ProgressStatus,
  type RecallOutcome,
  type PackIdByCardId,
  type StudyDirection,
  type StudyUnit,
  type StudyView,
} from "../types";
import { localizedCardContent } from "./locale";
import { messages, topicDisplayLabel } from "./messages";

export function unitKey(cardId: string, direction: StudyDirection): string {
  return `${cardId}::${direction}`;
}

export function progressDocumentId(cardId: string, direction: StudyDirection): string {
  return `${cardId}_${direction}`;
}

function canonicalDirectionFor(
  card: Flashcard,
  direction: StudyDirection,
): NeutralDirection | null {
  if (card.tipo === "concepto") {
    return direction === "hanzi-es" || direction === "es-hanzi"
      ? CONCEPT_DIRECTION
      : direction === CONCEPT_DIRECTION
        ? CONCEPT_DIRECTION
        : null;
  }
  if (direction === "hanzi-es") return "hanzi-meaning";
  if (direction === "es-hanzi") return "meaning-hanzi";
  if (direction === "hanzi-meaning" || direction === "meaning-hanzi") return direction;
  return null;
}

export function createStudyUnits(cards: Flashcard[]): StudyUnit[] {
  return cards.flatMap((card) => {
    const directions: readonly NeutralDirection[] =
      card.tipo === "concepto" ? [CONCEPT_DIRECTION] : NEUTRAL_STUDY_DIRECTIONS;
    return directions.map((direction) => ({
      key: unitKey(card.id, direction),
      cardId: card.id,
      direction,
      card,
    }));
  });
}

export function canonicalProgressForCards(
  cards: Flashcard[],
  progress: ProgressMap,
): ProgressMap {
  const cardById = new Map(cards.map((card) => [card.id, card]));
  const canonical: ProgressMap = {};
  const sourcePriorityByKey = new Map<string, number>();

  for (const entry of Object.values(progress)) {
    const card = cardById.get(entry.cardId);
    if (!card) continue;
    const canonicalDirection = canonicalDirectionFor(card, entry.direction);
    if (!canonicalDirection) continue;

    const canonicalKey = unitKey(entry.cardId, canonicalDirection);
    const candidate = { ...entry, direction: canonicalDirection };
    const existing = canonical[canonicalKey];
    const sourcePriority =
      entry.direction === canonicalDirection
        ? 2
        : entry.direction === "es-hanzi"
          ? 1
          : 0;
    const existingPriority = sourcePriorityByKey.get(canonicalKey) ?? -1;
    const candidateWins =
      !existing ||
      entry.clientUpdatedAt > existing.clientUpdatedAt ||
      (entry.clientUpdatedAt === existing.clientUpdatedAt &&
        sourcePriority > existingPriority);

    if (candidateWins) {
      canonical[canonicalKey] = candidate;
      sourcePriorityByKey.set(canonicalKey, sourcePriority);
    }
  }

  return canonical;
}

export function progressForStudyUnits(
  cards: Flashcard[],
  progress: ProgressMap,
): ProgressMap {
  return { ...progress, ...canonicalProgressForCards(cards, progress) };
}

export function normalizeSearch(value: string, locale: Locale): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase(locale)
    .trim();
}

// Every keystroke looks at every card, and normalizing them all takes most of that time.
const searchTexts = { es: new WeakMap<Flashcard, string>(), en: new WeakMap<Flashcard, string>() };

/** Everything a search looks at on a card. */
export function searchText(card: Flashcard, locale: Locale): string {
  const known = searchTexts[locale].get(card);
  if (known !== undefined) return known;
  const content = localizedCardContent(card, locale);
  const text = normalizeSearch(
    [
      card.hanzi,
      card.pinyin,
      content.meaning,
      content.explanation,
      card.ejemplo_hanzi,
      card.ejemplo_pinyin,
      content.example,
      content.tags,
      topicDisplayLabel(locale, card.tema),
      messages[locale].cardTypes[card.tipo],
    ].join(" "),
    locale,
  );
  searchTexts[locale].set(card, text);
  return text;
}

export function matchesFilters(
  card: Flashcard,
  filters: Filters,
  locale: Locale,
): boolean {
  if (filters.topic !== "all" && card.tema !== filters.topic) return false;
  if (filters.type !== "all" && card.tipo !== filters.type) return false;

  const query = normalizeSearch(filters.query, locale);
  return !query || searchText(card, locale).includes(query);
}

export function unitBelongsToView(
  unit: StudyUnit,
  view: StudyView,
  progress: ProgressMap,
  favorites: FavoriteMap = {},
): boolean {
  if (view === "favorites") return favorites[unit.cardId]?.favorite ?? false;
  const status = progress[unit.key]?.status;
  if (view === "study") return status !== "known";
  if (view === "mastered") return status === "known";
  return false;
}

export function visibleUnits(
  units: StudyUnit[],
  view: StudyView,
  progress: ProgressMap,
  filters: Filters,
  favorites: FavoriteMap,
  openPackIds: ReadonlySet<string>,
  packIdByCardId: PackIdByCardId,
  locale: Locale,
): StudyUnit[] {
  return units.filter(
    (unit) =>
      unitBelongsToView(unit, view, progress, favorites) &&
      (view !== "study" || progress[unit.key]?.status !== undefined ||
        openPackIds.has(packIdByCardId[unit.cardId])) &&
      matchesFilters(unit.card, filters, locale),
  );
}

export function inferOpenPacksForPackStateMigration(
  orderedPackIds: string[],
  packIdByCardId: PackIdByCardId,
  progress: ProgressMap,
  favorites: FavoriteMap,
): string[] {
  const inferred = new Set<string>(orderedPackIds.slice(0, 1));
  for (const entry of Object.values(progress)) {
    const packId = packIdByCardId[entry.cardId];
    if (packId) inferred.add(packId);
  }
  for (const entry of Object.values(favorites)) {
    if (!entry.favorite) continue;
    const packId = packIdByCardId[entry.cardId];
    if (packId) inferred.add(packId);
  }
  return orderedPackIds.filter((packId) => inferred.has(packId));
}

export function mergePackStates(
  local: CardPackState,
  cloud: CardPackState,
): CardPackState {
  if (local.resetAt !== cloud.resetAt) {
    return local.resetAt > cloud.resetAt ? local : cloud;
  }
  return {
    ...(local.clientUpdatedAt > cloud.clientUpdatedAt ? local : cloud),
    openPackIds: [...new Set([...local.openPackIds, ...cloud.openPackIds])].sort(),
    clientUpdatedAt: Math.max(local.clientUpdatedAt, cloud.clientUpdatedAt),
  };
}

export function mergePackStatesWithGuest(
  orderedPackIds: string[],
  local: CardPackState,
  cloud: CardPackState,
  guestOpenPackIds: string[],
): CardPackState {
  const merged = mergePackStates(local, cloud);
  return {
    ...merged,
    openPackIds: orderedPackIds.filter(
      (packId) =>
        merged.openPackIds.includes(packId) || guestOpenPackIds.includes(packId),
    ),
  };
}

export function mergeGuestOpenPacks(
  orderedPackIds: string[],
  accountState: CardPackState,
  guestState: CardPackState | null,
  inferredOpenPackIds: string[],
): CardPackState {
  return {
    ...accountState,
    openPackIds: orderedPackIds.filter(
      (packId) =>
        accountState.openPackIds.includes(packId) ||
        guestState?.openPackIds.includes(packId) ||
        inferredOpenPackIds.includes(packId),
    ),
    clientUpdatedAt: Math.max(
      accountState.clientUpdatedAt,
      guestState?.clientUpdatedAt ?? 0,
    ),
  };
}

export function packOpeningThresholdReached(
  units: StudyUnit[],
  openPackIds: ReadonlySet<string>,
  packIdByCardId: PackIdByCardId,
  progress: ProgressMap,
): boolean {
  const openUnits = units.filter((unit) =>
    openPackIds.has(packIdByCardId[unit.cardId]),
  );
  if (openUnits.length === 0) return false;
  const mastered = openUnits.filter(
    (unit) => progress[unit.key]?.status === "known",
  ).length;
  return mastered / openUnits.length >= 0.8;
}

interface ResettableEntry {
  clientUpdatedAt: number;
  resetAt?: number;
}

export function entriesWithResetBoundary<T extends ResettableEntry>(
  entries: Record<string, T>,
  resetAt: number,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(entries).map(([key, entry]) => [key, { ...entry, resetAt, schemaVersion: 2 }]),
  );
}

export function entriesAtResetBoundary<T extends ResettableEntry>(
  entries: Record<string, T>,
  resetAt: number,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(entries).filter(([, entry]) => (entry.resetAt ?? 0) === resetAt),
  );
}

/**
 * What still counts once an account's Reset Boundary is known: entries that
 * already carry it, and those studied after it by a guest or an offline device
 * that had not heard of it. The latter join the boundary.
 */
export function entriesSinceReset<T extends ResettableEntry>(
  entries: Record<string, T>,
  resetAt: number,
): Record<string, T> {
  const unaware = Object.fromEntries(
    Object.entries(entries).filter(([, entry]) => entry.clientUpdatedAt > resetAt),
  );
  return { ...entriesWithResetBoundary(unaware, resetAt), ...entriesAtResetBoundary(entries, resetAt) };
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [result[index], result[target]] = [result[target], result[index]];
  }
  return result;
}

export function reshuffleStudyQueueAfterPackOpening<T>(
  queue: readonly T[],
  currentIndex: number,
  additions: readonly T[],
  random: () => number = Math.random,
): T[] {
  const preservedLength = Math.min(Math.max(currentIndex + 1, 0), queue.length);
  return [
    ...queue.slice(0, preservedLength),
    ...shuffle([...queue.slice(preservedLength), ...additions], random),
  ];
}

export function nextClientTimestamp(
  previous?: Pick<ProgressEntry | FavoriteEntry, "clientUpdatedAt">,
  now = Date.now(),
): number {
  return Math.max(now, (previous?.clientUpdatedAt ?? 0) + 1);
}

interface TimestampedEntry {
  clientUpdatedAt: number;
}

export function mergeCloudEntries<T extends TimestampedEntry>(
  local: Record<string, T>,
  cloud: Record<string, T>,
): { merged: Record<string, T>; localWinners: Record<string, T> } {
  const merged: Record<string, T> = {};
  const localWinners: Record<string, T> = {};
  const keys = new Set([...Object.keys(local), ...Object.keys(cloud)]);

  for (const key of keys) {
    const localEntry = local[key];
    const cloudEntry = cloud[key];
    if (!cloudEntry || (localEntry && localEntry.clientUpdatedAt > cloudEntry.clientUpdatedAt)) {
      if (localEntry) {
        merged[key] = localEntry;
        localWinners[key] = localEntry;
      }
    } else {
      merged[key] = cloudEntry;
    }
  }
  return { merged, localWinners };
}

export function mergeLocalEntries<T extends TimestampedEntry>(
  ...sources: Array<Record<string, T>>
): Record<string, T> {
  const merged: Record<string, T> = {};
  for (const source of sources) {
    for (const [key, entry] of Object.entries(source)) {
      if (!merged[key] || entry.clientUpdatedAt >= merged[key].clientUpdatedAt) {
        merged[key] = entry;
      }
    }
  }
  return merged;
}

// Spaced review of mastered units. Learners only answer "still know it" or
// "back to Study", so a Leitner-style ladder of expanding intervals fits
// better than graded schedulers such as SM-2 or FSRS, which need a rating
// per answer. A unit is due once the interval for its stage has passed
// since it was last marked known; each successful review climbs one rung.
const DAY_MS = 24 * 60 * 60 * 1000;
export const REVIEW_INTERVAL_DAYS = [3, 7, 14, 30, 60, 120, 240] as const;
export const MAX_REVIEW_STAGE = REVIEW_INTERVAL_DAYS.length - 1;
/** One review is sprinkled in after this many regular Study cards. */
export const REVIEW_SPACING = 4;
export const MAX_REVIEWS_PER_SESSION = 10;

export function reviewDueAt(entry: ProgressEntry): number {
  const stage = Math.min(entry.reviewStage ?? 0, MAX_REVIEW_STAGE);
  return entry.clientUpdatedAt + REVIEW_INTERVAL_DAYS[stage] * DAY_MS;
}

export function isReviewDue(entry: ProgressEntry | undefined, now: number): boolean {
  return entry?.status === "known" && reviewDueAt(entry) <= now;
}

/**
 * The stage a unit carries after being marked with `status`. Confirming a
 * due unit as known climbs the ladder; confirming it early keeps its stage;
 * mastering it from Study, or sending it back, starts the ladder again.
 */
export function nextReviewStage(
  previous: ProgressEntry | undefined,
  status: ProgressStatus,
  now: number,
): number {
  if (status !== "known" || previous?.status !== "known") return 0;
  const stage = previous.reviewStage ?? 0;
  return isReviewDue(previous, now) ? Math.min(stage + 1, MAX_REVIEW_STAGE) : stage;
}

/** Due mastered units, most overdue (relative to their interval) first. */
export function dueReviewUnits(
  units: StudyUnit[],
  progress: ProgressMap,
  filters: Filters,
  locale: Locale,
  now: number,
): StudyUnit[] {
  const overdue = (unit: StudyUnit) => {
    const entry = progress[unit.key];
    const interval = reviewDueAt(entry) - entry.clientUpdatedAt;
    return (now - entry.clientUpdatedAt) / interval;
  };
  return units
    .filter(
      (unit) =>
        isReviewDue(progress[unit.key], now) &&
        matchesFilters(unit.card, filters, locale),
    )
    .map((unit) => ({ unit, overdue: overdue(unit) }))
    .sort((a, b) => b.overdue - a.overdue)
    .map(({ unit }) => unit);
}

/**
 * Mixes due reviews into a Study session: one after every REVIEW_SPACING
 * regular cards, so reviews stay an occasional surprise rather than a
 * backlog wall. When nothing else is left to study, a session of reviews
 * alone keeps mastered material fresh. Reviews that do not fit stay due
 * for a later session.
 */
export function sprinkleReviews<T>(regular: readonly T[], reviews: readonly T[]): T[] {
  const slots =
    regular.length === 0
      ? MAX_REVIEWS_PER_SESSION
      : Math.max(1, Math.floor(regular.length / REVIEW_SPACING));
  const chosen = reviews.slice(0, Math.min(slots, MAX_REVIEWS_PER_SESSION));
  if (regular.length === 0) return [...chosen];

  const result: T[] = [];
  let next = 0;
  regular.forEach((unit, index) => {
    result.push(unit);
    if ((index + 1) % REVIEW_SPACING === 0 && next < chosen.length) {
      result.push(chosen[next]);
      next += 1;
    }
  });
  return [...result, ...chosen.slice(next)];
}

/** The Study session, hard units first, with due reviews sprinkled in. */
export function studySessionQueue(
  regular: readonly StudyUnit[],
  units: StudyUnit[],
  progress: ProgressMap,
  filters: Filters,
  locale: Locale,
  random: () => number = Math.random,
  now: number = Date.now(),
): { queue: StudyUnit[]; reviewKeys: Set<string> } {
  const queue = sprinkleReviews(
    weightedShuffle(regular, (unit) => difficultyWeight(progress[unit.key]), random),
    dueReviewUnits(units, progress, filters, locale, now),
  );
  const regularKeys = new Set(regular.map((unit) => unit.key));
  return {
    queue,
    reviewKeys: new Set(
      queue.filter((unit) => !regularKeys.has(unit.key)).map((unit) => unit.key),
    ),
  };
}

// Difficulty from one simple question. After each reveal the learner says
// whether they got it; nothing finer than that. Misses (lapses) and recalls
// in a row (streak) are the same signals Leitner boxes and Duolingo's
// half-life regression use: units that keep slipping come early and come
// back within the session, units recalled again and again drift later.
export const MAX_COUNTED_LAPSES = 5;
export const MAX_COUNTED_STREAK = 3;
/** Must match the bound on lapses and streak in firestore.rules. */
export const MAX_STORED_COUNT = 999;
/** A missed unit comes back this many cards later in the same session... */
export const RELEARN_GAP = 3;
/** ...at most this many extra times, so a hard card cannot take over a session. */
export const MAX_RELEARNS_PER_SESSION = 2;

/** Lapses and streak after answering, kept as they were without an outcome. */
export function nextRecallStats(
  previous: ProgressEntry | undefined,
  outcome: RecallOutcome | undefined,
): { lapses: number; streak: number } {
  const lapses = previous?.lapses ?? 0;
  const streak = previous?.streak ?? 0;
  if (outcome === "missed") return { lapses: Math.min(lapses + 1, MAX_STORED_COUNT), streak: 0 };
  if (outcome === "recalled") return { lapses, streak: Math.min(streak + 1, MAX_STORED_COUNT) };
  return { lapses, streak };
}

/** A unit recalled on this many different days, with no miss in between, is mastered. */
export const MASTERY_DAYS = 3;

/** The days that count toward mastery after answering on `today`. Recalls on one day count once. */
export function nextRecallDays(
  previous: ProgressEntry | undefined,
  outcome: RecallOutcome | undefined,
  today: string,
): string[] {
  if (outcome === "missed") return [];
  const days = previous?.recallDays ?? [];
  return outcome === "recalled" && !days.includes(today) ? [...days, today] : days;
}

/** Whether recalling a unit on `today` masters it. */
export function earnsMastery(previous: ProgressEntry | undefined, today: string): boolean {
  return nextRecallDays(previous, "recalled", today).length >= MASTERY_DAYS;
}

/**
 * How strongly a unit should be pulled toward the front of a session: 1 for
 * an unseen unit, up to 6 for one missed often, halving with each recall in
 * a row since the last miss.
 */
export function difficultyWeight(entry: ProgressEntry | undefined): number {
  const lapses = Math.min(entry?.lapses ?? 0, MAX_COUNTED_LAPSES);
  const streak = Math.min(entry?.streak ?? 0, MAX_COUNTED_STREAK);
  return (1 + lapses) / 2 ** streak;
}

/**
 * A random order in which heavier items tend to come first (Efraimidis and
 * Spirakis): every item still has a chance at every position, so the
 * session stays varied while hard units surface sooner.
 */
export function weightedShuffle<T>(
  items: readonly T[],
  weight: (item: T) => number,
  random: () => number = Math.random,
): T[] {
  return items
    .map((item) => ({ item, key: Math.pow(random(), 1 / weight(item)) }))
    .sort((a, b) => b.key - a.key)
    .map(({ item }) => item);
}

/**
 * The queue with a missed unit queued again a few cards ahead, or after the
 * last card when fewer remain. A unit missed on the very last card is not
 * queued again, since it would come straight back; its lapse still pulls it
 * forward next session.
 */
export function requeueMissedUnit<T>(
  queue: readonly T[],
  currentIndex: number,
  unit: T,
): T[] | null {
  if (currentIndex + 1 >= queue.length) return null;
  const position = Math.min(currentIndex + 1 + RELEARN_GAP, queue.length);
  return [...queue.slice(0, position), unit, ...queue.slice(position)];
}

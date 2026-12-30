import type {
  FavoriteMap,
  Filters,
  Locale,
  PackIdByCardId,
  ProgressMap,
  ProgressStatus,
  RecallOutcome,
  SessionTally,
  StudyUnit,
  StudyView,
} from "../types";
import {
  earnsMastery,
  MAX_RELEARNS_PER_SESSION,
  requeueMissedUnit,
  reshuffleStudyQueueAfterPackOpening,
  shuffle,
  studySessionQueue,
  unitBelongsToView,
  visibleUnits,
} from "./study";
import { localDay } from "./studyDays";

/**
 * One pass through the cards of a view. Every step returns the session after
 * it and leaves saving the answer to the caller. `StudySession.swift` is its
 * port, whose tests replay the walks `build_mac_data.mjs` takes through this
 * one, so change both together.
 */
export interface StudySession {
  readonly view: StudyView;
  readonly queue: readonly StudyUnit[];
  readonly index: number;
  readonly revealed: boolean;
  readonly completed: boolean;
  readonly tally: Readonly<SessionTally>;
  /** Mastered units sprinkled into Study for Spaced Review. */
  readonly reviewKeys: ReadonlySet<string>;
  /** How often each missed unit has been queued again. */
  readonly relearnCounts: Readonly<Record<string, number>>;
}

/** What the learner has saved, as far as it decides which cards belong in a view. */
export interface SavedStudy {
  progress: ProgressMap;
  favorites: FavoriteMap;
}

/**
 * What the learner says after seeing the answer. `primary` leaves the card
 * where it is, unless that recall masters it, and `secondary` moves it between
 * Study and Mastered. Saying that a card is known already needs no answer.
 */
export type Choice = "missed" | "primary" | "secondary";

export interface CurrentCard {
  unit: StudyUnit;
  isReview: boolean;
  /** Counts as mastered, so `secondary` sends it back to Study. */
  isMastered: boolean;
  offersMissed: boolean;
  offersSkip: boolean;
  /** What `primary` means for this card, which names its button. */
  primary: "recalled" | "stillKnown" | "continue";
}

export interface Answer {
  unit: StudyUnit;
  status: ProgressStatus;
  /** Left out when the answer says nothing about how hard a card is. */
  outcome: RecallOutcome | undefined;
  /** This recall was the last one it took, so the card moves to Mastered by itself. */
  earnedMastery: boolean;
}

interface SessionStart extends SavedStudy {
  view: StudyView;
  units: StudyUnit[];
  openPackIds: ReadonlySet<string>;
  packIdByCardId: PackIdByCardId;
  filters: Filters;
  locale: Locale;
}

export function startSession(
  { view, units, progress, favorites, openPackIds, packIdByCardId, filters, locale }: SessionStart,
  random: () => number = Math.random,
  now: number = Date.now(),
): StudySession {
  const visible = visibleUnits(units, view, progress, filters, favorites, openPackIds, packIdByCardId, locale);
  const { queue, reviewKeys } = view === "study"
    ? studySessionQueue(visible, units, progress, filters, locale, random, now)
    : { queue: shuffle(visible, random), reviewKeys: new Set<string>() };
  return {
    view, queue, reviewKeys,
    index: 0,
    revealed: false,
    completed: false,
    tally: { primary: 0, secondary: 0, skipped: 0, reviewed: 0 },
    relearnCounts: {},
  };
}

/** The card on screen, or null when the session is empty or completed. */
export function currentCard(session: StudySession, saved: SavedStudy): CurrentCard | null {
  const unit = session.completed ? undefined : session.queue[session.index];
  if (!unit) return null;
  const { view } = session;
  const isReview = session.reviewKeys.has(unit.key);
  return {
    unit,
    isReview,
    isMastered: isReview || view === "mastered" ||
      (view === "favorites" && saved.progress[unit.key]?.status === "known"),
    offersMissed: view === "study" && !isReview,
    offersSkip: view === "study",
    primary: isReview ? "stillKnown" : view === "study" ? "recalled" : "continue",
  };
}

export function reveal(session: StudySession): StudySession {
  return session.completed || session.index >= session.queue.length ? session : { ...session, revealed: true };
}

/**
 * The answer to save and the session after it. Null when the card does not
 * offer `choice`, or not before its answer is shown.
 */
export function answerCard(
  session: StudySession,
  choice: Choice,
  saved: SavedStudy,
  now: number = Date.now(),
): { session: StudySession; answer: Answer } | null {
  const card = currentCard(session, saved);
  if (!card || (choice === "missed" && !card.offersMissed)) return null;
  const { unit, isReview, isMastered } = card;
  if (!session.revealed && (isMastered || choice !== "secondary")) return null;

  const missed = choice === "missed" || (isMastered && choice === "secondary");
  const earnedMastery = card.primary === "recalled" && choice === "primary" &&
    earnsMastery(saved.progress[unit.key], localDay(now));
  const status: ProgressStatus =
    earnedMastery || (choice !== "missed" && isMastered === (choice === "primary")) ? "known" : "learning";
  // Neither leafing through favorites nor an answer nobody has seen says how hard a card is.
  const outcome = session.view === "favorites" || !session.revealed ? undefined : missed ? "missed" : "recalled";
  // A forgotten review counts with the cards kept in Study.
  const counted = isReview
    ? choice === "primary" ? "reviewed" : "primary"
    : earnedMastery || choice === "secondary" ? "secondary" : "primary";
  const next = {
    ...session,
    tally: { ...session.tally, [counted]: session.tally[counted] + 1 },
    // ...and is an ordinary Study card for the rest of the session.
    reviewKeys: isReview && status === "learning"
      ? new Set([...session.reviewKeys].filter((key) => key !== unit.key))
      : session.reviewKeys,
  };

  const relearns = session.relearnCounts[unit.key] ?? 0;
  const longer = missed && session.view === "study" && relearns < MAX_RELEARNS_PER_SESSION
    ? requeueMissedUnit(session.queue, session.index, unit)
    : null;
  const progress = {
    ...saved.progress,
    [unit.key]: { ...saved.progress[unit.key], status },
  };
  return {
    answer: { unit, status, outcome, earnedMastery },
    session: advance(
      longer
        ? { ...next, queue: longer, relearnCounts: { ...session.relearnCounts, [unit.key]: relearns + 1 } }
        : next,
      { ...saved, progress },
    ),
  };
}

export function skipCard(session: StudySession, saved: SavedStudy): StudySession {
  if (!currentCard(session, saved)?.offersSkip) return session;
  return advance({ ...session, tally: { ...session.tally, skipped: session.tally.skipped + 1 } }, saved);
}

/** Mixes the units of a newly opened pack into the cards still ahead. */
export function addUnits(
  session: StudySession,
  additions: readonly StudyUnit[],
  random: () => number = Math.random,
): StudySession {
  const queued = new Set(session.queue.map((unit) => unit.key));
  const fresh = additions.filter((unit) => !queued.has(unit.key));
  if (session.view !== "study" || fresh.length === 0) return session;
  // A completed session goes on with the new cards.
  const resumed = session.completed
    ? { ...session, index: session.queue.length, completed: false, revealed: false }
    : session;
  return { ...resumed, queue: reshuffleStudyQueueAfterPackOpening(session.queue, resumed.index, fresh, random) };
}

/**
 * Moves on when the current card has left the view, for example after its
 * star was taken away or another device answered it. Returns the same session
 * when it has not.
 */
export function leaveCardOutsideView(session: StudySession, saved: SavedStudy): StudySession {
  const unit = currentCard(session, saved)?.unit;
  if (!unit || belongs(session, unit, saved)) return session;
  if (session.view === "favorites" && !session.queue.some((queued) => belongs(session, queued, saved))) {
    return { ...session, queue: [], index: 0, revealed: false };
  }
  return advance(session, saved);
}

function belongs(session: StudySession, unit: StudyUnit, { progress, favorites }: SavedStudy): boolean {
  return session.reviewKeys.has(unit.key) || unitBelongsToView(unit, session.view, progress, favorites);
}

function advance(session: StudySession, saved: SavedStudy): StudySession {
  let index = session.index + 1;
  // A repeat of a card mastered earlier in this session no longer belongs here.
  while (index < session.queue.length && !belongs(session, session.queue[index], saved)) index += 1;
  return { ...session, index, revealed: false, completed: index >= session.queue.length };
}

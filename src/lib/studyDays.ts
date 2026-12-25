import type {
  ProgressEntry,
  ProgressMap,
  RecallOutcome,
  StudyDayMap,
} from "../types";
import { MAX_REVIEW_STAGE, nextClientTimestamp, REVIEW_INTERVAL_DAYS } from "./study";

// Progress only keeps the latest state of each unit, so the stats screen needs
// this as well: one small record per device and day. Devices never share a
// record, which is why counts from two of them can simply be added up.

export const ESTIMATE_SOURCE = "estimate";
/** The longest range the stats screen shows. */
export const ESTIMATED_WEEKS = 26;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface UnitTotals {
  mastered: number;
  learning: number;
}

export function studyDayKey(day: string, source: string): string {
  return `${day}_${source}`;
}

/** The calendar day where the learner is, as YYYY-MM-DD. */
export function localDay(at: number): string {
  const date = new Date(at);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function addDays(day: string, count: number): string {
  return new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** `progress` must be canonical, or a unit saved under an old name counts twice. */
export function unitTotals(progress: ProgressMap): UnitTotals {
  const totals = { mastered: 0, learning: 0 };
  for (const { status } of Object.values(progress)) {
    totals[status === "known" ? "mastered" : "learning"] += 1;
  }
  return totals;
}

/** The latest a known unit can have been mastered: each review stage took at least its interval. */
function masteredBy(entry: ProgressEntry): number {
  const intervals = REVIEW_INTERVAL_DAYS.slice(0, Math.min(entry.reviewStage ?? 0, MAX_REVIEW_STAGE));
  return entry.clientUpdatedAt - intervals.reduce<number>((sum, days) => sum + days, 0) * DAY_MS;
}

/**
 * What the weeks before the first record probably looked like, judging by when
 * each unit last changed. Kept once, because the same guess made later would
 * lose every unit reviewed since.
 */
export function estimateStudyDays(
  progress: ProgressMap,
  { today, now, resetAt }: { today: string; now: number; resetAt: number },
): StudyDayMap {
  const days: StudyDayMap = {};
  const entries = Object.values(progress);
  if (entries.length === 0) return days;
  for (let week = 1; week <= ESTIMATED_WEEKS; week += 1) {
    const day = addDays(today, -7 * week);
    const until = now - 7 * week * DAY_MS;
    const totals = unitTotals(
      Object.fromEntries(
        entries
          .filter((entry) => (entry.status === "known" ? masteredBy(entry) : entry.clientUpdatedAt) <= until)
          .map((entry, index) => [index, entry]),
      ),
    );
    days[studyDayKey(day, ESTIMATE_SOURCE)] = {
      day,
      source: ESTIMATE_SOURCE,
      answered: 0,
      missed: 0,
      recalled: 0,
      ...totals,
      // The same on every device, and older than anything recorded.
      clientUpdatedAt: Math.max(Date.parse(day), 0),
      serverUpdatedAt: null,
      resetAt,
      schemaVersion: 2,
    };
    if (totals.mastered + totals.learning === 0) break;
  }
  return days;
}

interface Answer {
  /** Canonical progress before and after the answer. */
  before: ProgressMap;
  after: ProgressMap;
  outcome: RecallOutcome | undefined;
  source: string;
  today: string;
  now: number;
  resetAt: number;
}

/** The records an answer changes: today's, and the estimate of the past before the very first one. */
export function recordAnswer(
  days: StudyDayMap,
  { before, after, outcome, source, today, now, resetAt }: Answer,
): StudyDayMap {
  const key = studyDayKey(today, source);
  const previous = days[key];
  return {
    ...(Object.keys(days).length === 0 ? estimateStudyDays(before, { today, now, resetAt }) : {}),
    [key]: {
      day: today,
      source,
      answered: (previous?.answered ?? 0) + 1,
      missed: (previous?.missed ?? 0) + (outcome === "missed" ? 1 : 0),
      recalled: (previous?.recalled ?? 0) + (outcome === "recalled" ? 1 : 0),
      ...unitTotals(after),
      clientUpdatedAt: nextClientTimestamp(previous, now),
      serverUpdatedAt: null,
      resetAt,
      schemaVersion: 2,
    },
  };
}

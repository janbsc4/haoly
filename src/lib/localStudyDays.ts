import type { StudyDay, StudyDayMap } from "../types";
import { createLocalStateStore, isNonNegativeInt } from "./localStateStore";
import { studyDayKey } from "./studyDays";

const GUEST_KEY = "yuwenke:guest-study-days:v1";
const USER_PREFIX = "yuwenke:user-study-days:v1:";
const OUTBOX_PREFIX = "yuwenke:study-days-outbox:v1:";
const SOURCE_KEY = "yuwenke:study-days-source:v1";

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SOURCE_PATTERN = /^[a-z0-9]{8,32}$/;
const COUNTS = ["answered", "missed", "recalled", "mastered", "learning"] as const;

function parseStudyDay(value: unknown): StudyDay | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const entry = value as Record<string, unknown>;
  const { day, source, clientUpdatedAt, serverUpdatedAt, resetAt, schemaVersion } = entry;
  if (typeof day !== "string" || !DAY_PATTERN.test(day) || Number.isNaN(Date.parse(day))) return undefined;
  if (typeof source !== "string" || !SOURCE_PATTERN.test(source)) return undefined;
  if (!COUNTS.every((name) => isNonNegativeInt(entry[name]))) return undefined;
  if (!isNonNegativeInt(clientUpdatedAt) || !isNonNegativeInt(resetAt)) return undefined;
  if (serverUpdatedAt !== null && !isNonNegativeInt(serverUpdatedAt)) return undefined;
  if (schemaVersion !== 2) return undefined;
  const { answered, missed, recalled, mastered, learning } = entry as unknown as StudyDay;
  return {
    day, source, answered, missed, recalled, mastered, learning,
    clientUpdatedAt, serverUpdatedAt, resetAt, schemaVersion,
  };
}

/** Malformed records are left out without losing the rest. */
export function parseStudyDays(entries: Record<string, unknown>): StudyDayMap {
  const days: StudyDayMap = {};
  for (const [key, candidate] of Object.entries(entries)) {
    const entry = parseStudyDay(candidate);
    if (entry && key === studyDayKey(entry.day, entry.source)) days[key] = entry;
  }
  return days;
}

export const localStudyDays = createLocalStateStore<StudyDayMap>({
  guestKey: GUEST_KEY,
  userPrefix: USER_PREFIX,
  outboxPrefix: OUTBOX_PREFIX,
  emptyValue: () => ({}),
  parse: (value) => {
    const entries = (value as { entries?: unknown } | null)?.entries;
    return typeof entries === "object" && entries !== null
      ? parseStudyDays(entries as Record<string, unknown>)
      : undefined;
  },
  serialize: (entries) => ({ schemaVersion: 1, entries }),
});

// Only for when storage is blocked: then nothing outlives the page anyway.
let sessionSource: string | null = null;

function newSource(): string {
  // Not crypto.randomUUID: it is missing where the page is served over plain HTTP.
  return Array.from({ length: 12 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
}

/** The random name this browser signs its records with. It says nothing about the learner. */
export function studyDaysSource(): string {
  try {
    const stored = window.localStorage.getItem(SOURCE_KEY);
    if (stored && SOURCE_PATTERN.test(stored)) return stored;
    const source = sessionSource ?? newSource();
    sessionSource = source;
    window.localStorage.setItem(SOURCE_KEY, source);
    return source;
  } catch {
    return (sessionSource ??= newSource());
  }
}

/**
 * Whoever studies here next signs with another name. Otherwise a day that
 * starts again from zero would overwrite what this browser already sent.
 */
export function renewStudyDaysSource(): void {
  sessionSource = null;
  try {
    window.localStorage.removeItem(SOURCE_KEY);
  } catch {
    // Without storage the name ends with the page.
  }
}

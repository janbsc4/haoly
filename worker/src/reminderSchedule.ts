import type { ReminderFrequency } from "../../shared/reminders";

// Pure schedule arithmetic on the learner's own clock. Intl is the only source
// of time zone rules, so daylight saving changes need no tables of our own.

const DAY_MS = 86_400_000;

interface CivilDate {
  year: number;
  month: number;
  day: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let cached = formatters.get(timeZone);
  if (!cached) {
    cached = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(timeZone, cached);
  }
  return cached;
}

/** The canonical IANA name, or null when the runtime does not know the zone. */
export function canonicalTimeZone(timeZone: string): string | null {
  // Offsets such as "+05:30" are accepted by Intl but are not IANA zones and cannot follow DST.
  if (!/^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+){0,2}$/.test(timeZone)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

function wallClock(instant: number, timeZone: string) {
  const parts: Record<string, number> = {};
  for (const part of formatter(timeZone).formatToParts(instant))
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  return parts as Record<"year" | "month" | "day" | "hour" | "minute" | "second", number>;
}

function offsetAt(instant: number, timeZone: string): number {
  const local = wallClock(instant, timeZone);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

function localDate(instant: number, timeZone: string): CivilDate {
  const { year, month, day } = wallClock(instant, timeZone);
  return { year, month, day };
}

function addDays(date: CivilDate, days: number): CivilDate {
  const moved = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return { year: moved.getUTCFullYear(), month: moved.getUTCMonth() + 1, day: moved.getUTCDate() };
}

/** 0 is Sunday. */
function weekdayOf(date: CivilDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

/** The instant the wall clock in `timeZone` shows `hour`:00 on `date`. */
function reminderInstant(date: CivilDate, timeZone: string, hour: number): number {
  const wall = Date.UTC(date.year, date.month - 1, date.day, hour);
  // The right offset is the one in force just before or just after any change near that day.
  const guesses = new Set([offsetAt(wall - DAY_MS, timeZone), offsetAt(wall + DAY_MS, timeZone)]);
  const candidates = [...guesses].map((offset) => wall - offset);
  const exact = candidates.filter((instant) => {
    const local = wallClock(instant, timeZone);
    return (
      local.year === date.year && local.month === date.month && local.day === date.day &&
      local.hour === hour && local.minute === 0
    );
  });
  // A skipped hour (spring forward) has no exact match: use the first instant after it.
  return exact.length > 0 ? Math.min(...exact) : Math.max(...candidates);
}

export interface Schedule {
  nextSendAt: number;
  /** Local weekday of opt-in for weekly reminders, 0 = Sunday. */
  weekday: number | null;
}

/** A fresh opt-in never gets a reminder on the day it happens. */
export function firstReminder(
  now: number,
  frequency: ReminderFrequency,
  timeZone: string,
  hour: number,
): Schedule {
  const today = localDate(now, timeZone);
  if (frequency === "daily")
    return { nextSendAt: reminderInstant(addDays(today, 1), timeZone, hour), weekday: null };
  return { nextSendAt: reminderInstant(addDays(today, 7), timeZone, hour), weekday: weekdayOf(today) };
}

/** The first reminder time strictly after `now`; weekly keeps its weekday. */
export function nextReminder(
  now: number,
  frequency: ReminderFrequency,
  weekday: number | null,
  timeZone: string,
  hour: number,
): number {
  const today = localDate(now, timeZone);
  for (let ahead = 0; ahead <= 8; ahead += 1) {
    const date = addDays(today, ahead);
    if (frequency === "weekly" && weekdayOf(date) !== weekday) continue;
    const instant = reminderInstant(date, timeZone, hour);
    if (instant > now) return instant;
  }
  throw new Error("No reminder time found.");
}

/**
 * The scheduled reminder moved to another hour, perhaps in a new zone: the new hour on the date it
 * was scheduled for when that is still ahead, otherwise its next occurrence. Never an earlier date,
 * so changing the time cannot add a reminder: none on the day of opting in, and never two in one day.
 * The date is read where it was scheduled, which keeps a weekly reminder on its weekday.
 */
export function movedReminder(
  now: number,
  scheduled: { at: number; timeZone: string },
  frequency: ReminderFrequency,
  weekday: number | null,
  timeZone: string,
  hour: number,
): number {
  const sameDate = reminderInstant(localDate(scheduled.at, scheduled.timeZone), timeZone, hour);
  return sameDate > now ? sameDate : nextReminder(now, frequency, weekday, timeZone, hour);
}

import type { PackIdByCardId, ProgressMap, StudyDayMap, StudyUnit } from "../types";
import { addDays, ESTIMATE_SOURCE, estimateStudyDays, unitTotals, type UnitTotals } from "./studyDays";

// The numbers behind the stats screen. mac/Sources/HaolyCore/Stats.swift is a
// port that must give the same answers, so change both together.

/** Four weeks, three months and six months, all whole weeks. */
export const STATS_RANGES = [28, 91, 182] as const;
export type StatsRange = (typeof STATS_RANGES)[number];

/** With fewer answers than this in a week, one miss would swing the share too far to mean anything. */
export const MIN_ANSWERS_FOR_SHARE = 5;

export interface CurvePoint extends UnitTotals {
  day: string;
}

export interface StatsWeek {
  /** The last of its seven days. */
  end: string;
  answered: number;
  /** Percentage of answers remembered, or null with too few to say. */
  remembered: number | null;
}

export interface Stats {
  curve: CurvePoint[];
  weeks: StatsWeek[];
  /** Units mastered since the curve began. */
  gained: number;
  /** The first recorded day, when the curve before it is an estimate. */
  estimatedBefore: string | null;
}

export interface StatsInput {
  /** Canonical, like everywhere the totals are counted. */
  progress: ProgressMap;
  studyDays: StudyDayMap;
  today: string;
  now: number;
}

function dayDistance(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / (24 * 60 * 60 * 1000));
}

/** One point per known day, oldest first, ending today with what is saved now. */
function knownDays({ progress, studyDays, today, now }: StatsInput) {
  const entries = Object.values(studyDays).filter((entry) => entry.day < today);
  const recorded = new Map<string, (typeof entries)[number]>();
  for (const entry of entries) {
    if (entry.source === ESTIMATE_SOURCE) continue;
    const other = recorded.get(entry.day);
    // Two devices on one day: the one used last knows best.
    if (!other || entry.clientUpdatedAt > other.clientUpdatedAt) recorded.set(entry.day, entry);
  }
  const isNew = !Object.values(studyDays).some((entry) => entry.source !== ESTIMATE_SOURCE && entry.day <= today);
  const firstRecorded = [...recorded.keys()].sort()[0] ?? today;
  // Before anything is recorded the estimate is only shown, not kept.
  const estimates = isNew && entries.length === 0
    ? Object.values(estimateStudyDays(progress, { today, now, resetAt: 0 }))
    : entries.filter((entry) => entry.source === ESTIMATE_SOURCE && entry.day < firstRecorded);
  const points = [
    ...estimates.map((entry) => ({ ...entry, estimated: true })),
    ...[...recorded.values()].map((entry) => ({ ...entry, estimated: false })),
  ].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return {
    points: [...points, { day: today, ...unitTotals(progress), estimated: false }],
    firstRecorded,
  };
}

/** Nothing changes between two recorded days; between two estimates the curve runs straight. */
function totalsOn(points: ReturnType<typeof knownDays>["points"], day: string): UnitTotals {
  const next = points.findIndex((point) => point.day > day);
  const before = points[(next === -1 ? points.length : next) - 1];
  if (!before) return { mastered: 0, learning: 0 };
  const after = points[next];
  if (!before.estimated || !after) return { mastered: before.mastered, learning: before.learning };
  const share = dayDistance(before.day, day) / dayDistance(before.day, after.day);
  const between = (from: number, to: number) => Math.round(from + (to - from) * share);
  return {
    mastered: between(before.mastered, after.mastered),
    learning: between(before.learning, after.learning),
  };
}

export function studyStats(input: StatsInput, range: StatsRange): Stats {
  const { studyDays, today } = input;
  const { points, firstRecorded } = knownDays(input);
  const step = range === 28 ? 1 : 7;
  const curve = Array.from({ length: range / step + 1 }, (_, index) => {
    const day = addDays(today, index * step - range);
    return { day, ...totalsOn(points, day) };
  });

  const weeks = Array.from({ length: range / 7 }, (_, index) => {
    const end = addDays(today, 7 * (index + 1) - range);
    const start = addDays(end, -6);
    let [answered, missed, recalled] = [0, 0, 0];
    for (const entry of Object.values(studyDays)) {
      if (entry.day < start || entry.day > end) continue;
      answered += entry.answered;
      missed += entry.missed;
      recalled += entry.recalled;
    }
    const rated = missed + recalled;
    return {
      end,
      answered,
      remembered: rated < MIN_ANSWERS_FOR_SHARE ? null : Math.round((100 * recalled) / rated),
    };
  });

  const estimated = curve.some((point) => point.day < firstRecorded && point.mastered + point.learning > 0);
  return {
    curve,
    weeks,
    gained: curve[curve.length - 1].mastered - curve[0].mastered,
    estimatedBefore: estimated ? firstRecorded : null,
  };
}

/** The shortest range that reaches back to the learner's first cards. */
export function firstRange(input: StatsInput): StatsRange {
  const { curve } = studyStats(input, 182);
  const first = curve.find((point) => point.mastered + point.learning > 0)?.day ?? input.today;
  const age = dayDistance(first, input.today);
  return STATS_RANGES.find((range) => age < range) ?? 182;
}

export interface PackStats {
  packId: string;
  mastered: number;
  total: number;
}

/** The packs a learner is on, the most complete first. */
export function packStats(
  units: StudyUnit[],
  orderedPackIds: string[],
  packIdByCardId: PackIdByCardId,
  openPackIds: ReadonlySet<string>,
  progress: ProgressMap,
): PackStats[] {
  const byPack = new Map(orderedPackIds.map((packId) => [packId, { packId, mastered: 0, total: 0 }]));
  for (const unit of units) {
    const pack = byPack.get(packIdByCardId[unit.cardId]);
    if (!pack) continue;
    pack.total += 1;
    if (progress[unit.key]?.status === "known") pack.mastered += 1;
  }
  return [...byPack.values()]
    .filter((pack) => pack.total > 0 && (openPackIds.has(pack.packId) || pack.mastered > 0))
    .sort((a, b) => b.mastered / b.total - a.mastered / a.total);
}

/** Round grid lines from 0 to just above `highest`, at most five apart. */
export function axisTicks(highest: number): number[] {
  const wanted = Math.max(highest, 5) / 5;
  const power = 10 ** Math.floor(Math.log10(wanted));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= wanted) ?? 10 * power;
  return Array.from({ length: Math.ceil(Math.max(highest, 5) / step) + 1 }, (_, index) => index * step);
}

import { axisTicks, firstRange, packStats, studyStats, type StatsInput } from "../src/lib/stats";
import { statsMessages } from "../src/lib/statsMessages";
import { addDays, studyDayKey } from "../src/lib/studyDays";
import type { ProgressEntry, ProgressMap, StudyDay, StudyDayMap, StudyUnit } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25, 12);
const today = "2026-12-25";

function known(count: number, daysAgo = 0): ProgressMap {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`${index}`, {
    status: "known", clientUpdatedAt: NOW - daysAgo * DAY,
  } as ProgressEntry]));
}

function days(...entries: Array<Partial<StudyDay> & { ago: number }>): StudyDayMap {
  return Object.fromEntries(entries.map(({ ago, ...entry }) => {
    const day = addDays(today, -ago);
    const source = entry.source ?? "browserone";
    return [studyDayKey(day, source), {
      day, source, answered: 0, missed: 0, recalled: 0, mastered: 0, learning: 0,
      clientUpdatedAt: NOW - ago * DAY, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2, ...entry,
    }];
  }));
}

const input = (progress: ProgressMap, studyDays: StudyDayMap = {}): StatsInput =>
  ({ progress, studyDays, today, now: NOW });

describe("the curve", () => {
  it("holds its level between study days and ends with what is saved now", () => {
    const { curve, gained, estimatedBefore } = studyStats(
      input(known(9), days({ ago: 10, mastered: 4, learning: 2 }, { ago: 5, mastered: 7 })), 28,
    );
    const on = (ago: number) => curve.find((point) => point.day === addDays(today, -ago));
    expect(curve).toHaveLength(29);
    expect(on(11)).toMatchObject({ mastered: 0, learning: 0 });
    expect(on(10)).toMatchObject({ mastered: 4, learning: 2 });
    expect(on(6)).toMatchObject({ mastered: 4, learning: 2 });
    expect(on(5)).toMatchObject({ mastered: 7 });
    expect(on(0)).toMatchObject({ mastered: 9 });
    expect(gained).toBe(9);
    expect(estimatedBefore).toBeNull();
  });

  it("believes the device used last when two recorded the same day", () => {
    const { curve } = studyStats(input(known(9), days(
      { ago: 3, mastered: 6, source: "browserone", clientUpdatedAt: 20 },
      { ago: 3, mastered: 5, source: "browsertwo", clientUpdatedAt: 10 },
    )), 28);
    expect(curve[25].mastered).toBe(6);
  });

  it("runs straight through the estimated past, and says where the estimate ends", () => {
    const { curve, estimatedBefore } = studyStats(input(known(9), days(
      { ago: 14, mastered: 0, source: "estimate" },
      { ago: 7, mastered: 7, source: "estimate" },
      { ago: 4, mastered: 7 },
      // Left over from another device; what was recorded wins.
      { ago: 2, mastered: 1, source: "estimate" },
    )), 28);
    expect(curve.slice(14).map((point) => point.mastered)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 7, 7, 7, 7, 7, 7, 9]);
    expect(estimatedBefore).toBe(addDays(today, -4));
  });

  it("estimates from saved progress before anything was recorded", () => {
    const { curve, estimatedBefore } = studyStats(input(known(6, 30)), 91);
    expect(curve).toHaveLength(14);
    // The points are a week apart: 28 days ago the cards were known, 35 days ago not yet.
    expect(curve.slice(-6).map((point) => point.mastered)).toEqual([0, 6, 6, 6, 6, 6]);
    expect(estimatedBefore).toBe(today);
  });
});

describe("the weeks", () => {
  it("adds up every device in seven days ending today", () => {
    const { weeks } = studyStats(input({}, days(
      { ago: 0, answered: 6, recalled: 5, missed: 1 },
      { ago: 6, answered: 4, recalled: 1, missed: 1, source: "browsertwo" },
      { ago: 7, answered: 20, recalled: 5, missed: 15 },
      { ago: 21, answered: 4, recalled: 0, missed: 4 },
    )), 28);
    expect(weeks).toEqual([
      // Four answers are too few for a share.
      { end: addDays(today, -21), answered: 4, remembered: null },
      { end: addDays(today, -14), answered: 0, remembered: null },
      { end: addDays(today, -7), answered: 20, remembered: 25 },
      { end: today, answered: 10, remembered: 75 },
    ]);
  });
});

it("starts with the shortest range that reaches the learner's first cards", () => {
  expect(firstRange(input(known(1)))).toBe(28);
  expect(firstRange(input(known(1), days({ ago: 20, mastered: 1 })))).toBe(28);
  expect(firstRange(input(known(1), days({ ago: 60, mastered: 1 })))).toBe(91);
  expect(firstRange(input(known(1), days({ ago: 300, mastered: 1 })))).toBe(182);
});

it("lists the packs a learner is on, the most complete first", () => {
  const unit = (cardId: string) => ({ key: `${cardId}::concept`, cardId }) as StudyUnit;
  const units = ["FC001", "FC002", "FC003", "FC004", "FC005"].map(unit);
  const packs = { FC001: "CP001", FC002: "CP001", FC003: "CP002", FC004: "CP003", FC005: "CP004" };
  const progress = Object.fromEntries(
    ["FC001", "FC004"].map((id) => [`${id}::concept`, { status: "known" } as ProgressEntry]),
  );
  // CP003 is closed but has a mastered card; CP004 is closed and untouched.
  expect(packStats(units, ["CP001", "CP002", "CP003", "CP004"], packs, new Set(["CP001", "CP002"]), progress)).toEqual([
    { packId: "CP003", mastered: 1, total: 1 },
    { packId: "CP001", mastered: 1, total: 2 },
    { packId: "CP002", mastered: 0, total: 1 },
  ]);
});

it.each([
  [0, [0, 1, 2, 3, 4, 5]],
  [7, [0, 2, 4, 6, 8]],
  [436, [0, 100, 200, 300, 400, 500]],
  [1246, [0, 500, 1000, 1500]],
])("draws round grid lines up to %i", (highest, ticks) => {
  expect(axisTicks(highest)).toEqual(ticks);
});

it("only inserts values into its sentences, so that the Mac app can too", () => {
  for (const messages of Object.values(statsMessages)) {
    for (const sentence of Object.values(messages)) {
      if (typeof sentence !== "function") continue;
      const fill = sentence as (...values: unknown[]) => string;
      expect(fill("{a}", "{b}").replace("{a}", "7").replace("{b}", "9")).toBe(fill(7, 9));
    }
  }
});

import { localStudyDays, renewStudyDaysSource, studyDaysSource } from "../src/lib/localStudyDays";
import { addDays, estimateStudyDays, localDay, recordAnswer, studyDayKey } from "../src/lib/studyDays";
import type { ProgressEntry, ProgressMap, StudyDay } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25, 12);
const today = "2026-12-25";
const source = "thisbrowser1";

function progress(...entries: Array<Partial<ProgressEntry> & { daysAgo: number }>): ProgressMap {
  return Object.fromEntries(
    entries.map(({ daysAgo, ...entry }, index) => {
      const cardId = `FC00${index + 1}`;
      return [`${cardId}::hanzi-meaning`, {
        cardId, direction: "hanzi-meaning", status: "known", clientUpdatedAt: NOW - daysAgo * DAY,
        serverUpdatedAt: null, resetAt: 0, schemaVersion: 2, ...entry,
      }];
    }),
  );
}

const answer = { before: {}, outcome: "recalled", source, today, now: NOW, resetAt: 0 } as const;

describe("daily records", () => {
  it("names the day where the learner is and counts days across months", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59).getTime())).toBe("2026-01-05");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-12-25", 7)).toBe("2027-01-01");
  });

  it("adds each answer to today's record and keeps the totals after it", () => {
    const key = studyDayKey(today, source);
    const first = recordAnswer({}, { ...answer, after: progress({ daysAgo: 0 }) });
    const second = recordAnswer(first, {
      ...answer, outcome: "missed", after: progress({ daysAgo: 0 }, { daysAgo: 0, status: "learning" }),
    });
    const third = recordAnswer(second, { ...answer, outcome: undefined, after: progress({ daysAgo: 0 }) });
    expect(second[key]).toMatchObject({ answered: 2, missed: 1, recalled: 1, mastered: 1, learning: 1 });
    expect(third[key]).toMatchObject({ answered: 3, missed: 1, recalled: 1, mastered: 1, learning: 0 });
    // Always newer, or the account would refuse the change.
    expect(third[key].clientUpdatedAt).toBeGreaterThan(second[key].clientUpdatedAt);
  });

  it("estimates the past once, before the very first answer", () => {
    const before = progress({ daysAgo: 10 }, { daysAgo: 1, reviewStage: 2 }, { daysAgo: 20, status: "learning" });
    const changed = recordAnswer({}, { ...answer, before, after: before });
    const estimates = Object.values(changed).filter((entry) => entry.source === "estimate");
    // Two passed reviews took at least 3 + 7 days, so the second card was mastered 11 days ago or earlier.
    expect(estimates.map(({ day, mastered, learning }) => [day, mastered, learning])).toEqual([
      ["2026-12-18", 2, 1],
      ["2026-12-11", 0, 1],
      ["2026-12-04", 0, 0],
    ]);
    expect(estimates.every((entry) => entry.answered === 0)).toBe(true);
    expect(Object.keys(recordAnswer(changed, { ...answer, before, after: before }))).toEqual([studyDayKey(today, source)]);
  });

  it("has no past to estimate for a new learner", () => {
    expect(estimateStudyDays({}, { today, now: NOW, resetAt: 0 })).toEqual({});
  });
});

describe("stored daily records", () => {
  const saved: StudyDay = {
    day: today, source, answered: 3, missed: 1, recalled: 2, mastered: 5, learning: 4,
    clientUpdatedAt: NOW, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2,
  };
  const key = studyDayKey(today, source);

  it("round-trips records and leaves out malformed ones", () => {
    localStudyDays.writeGuest({ [key]: saved });
    expect(localStudyDays.readGuest().value).toEqual({ [key]: saved });
    window.localStorage.setItem("yuwenke:guest-study-days:v1", JSON.stringify({
      schemaVersion: 1,
      entries: {
        [key]: saved,
        wrong_key: saved,
        [studyDayKey(today, "otherbrowser")]: { ...saved, source: "otherbrowser", answered: -1 },
        [studyDayKey("2026-13-45", source)]: { ...saved, day: "2026-13-45" },
      },
    }));
    expect(localStudyDays.readGuest().value).toEqual({ [key]: saved });
  });

  it("signs with one name until the browser changes hands", () => {
    const name = studyDaysSource();
    expect(name).toMatch(/^[a-z0-9]{12}$/);
    expect(studyDaysSource()).toBe(name);
    renewStudyDaysSource();
    expect(studyDaysSource()).not.toBe(name);
  });
});

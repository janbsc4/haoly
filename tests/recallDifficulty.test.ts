import { readFileSync } from "node:fs";

import {
  MAX_COUNTED_LAPSES,
  MAX_STORED_COUNT,
  RELEARN_GAP,
  difficultyWeight,
  nextRecallStats,
  requeueMissedUnit,
  weightedShuffle,
} from "../src/lib/study";
import type { ProgressEntry } from "../src/types";

function learning(lapses?: number, streak?: number): ProgressEntry {
  return {
    cardId: "FC001",
    direction: "hanzi-meaning",
    status: "learning",
    clientUpdatedAt: 1,
    serverUpdatedAt: null,
    resetAt: 0,
    schemaVersion: 2,
    ...(lapses === undefined ? {} : { lapses }),
    ...(streak === undefined ? {} : { streak }),
  };
}

describe("recall stats from the did-you-get-it answer", () => {
  it("counts a miss and breaks the streak", () => {
    expect(nextRecallStats(learning(1, 4), "missed")).toEqual({ lapses: 2, streak: 0 });
  });

  it("extends the streak on a recall without forgiving past misses", () => {
    expect(nextRecallStats(learning(2, 1), "recalled")).toEqual({ lapses: 2, streak: 2 });
  });

  it("starts from zero for unseen and legacy units", () => {
    expect(nextRecallStats(undefined, "recalled")).toEqual({ lapses: 0, streak: 1 });
  });

  it("caps both counts at the bound the Firestore rules accept", () => {
    expect(nextRecallStats(learning(MAX_STORED_COUNT, 0), "missed").lapses).toBe(MAX_STORED_COUNT);
    expect(nextRecallStats(learning(0, MAX_STORED_COUNT), "recalled").streak).toBe(MAX_STORED_COUNT);
    const rules = readFileSync("firestore.rules", "utf8");
    expect(rules).toContain(`data[field] <= ${MAX_STORED_COUNT}`);
  });

  it("keeps the counts when no rating was given", () => {
    expect(nextRecallStats(learning(3, 1), undefined)).toEqual({ lapses: 3, streak: 1 });
  });
});

describe("difficulty weight", () => {
  it("gives unseen units a neutral weight", () => {
    expect(difficultyWeight(undefined)).toBe(1);
  });

  it("grows with misses up to a cap", () => {
    expect(difficultyWeight(learning(2))).toBe(3);
    expect(difficultyWeight(learning(50))).toBe(1 + MAX_COUNTED_LAPSES);
  });

  it("halves with each recall in a row, up to a floor", () => {
    expect(difficultyWeight(learning(0, 1))).toBe(0.5);
    expect(difficultyWeight(learning(1, 1))).toBe(1);
    expect(difficultyWeight(learning(0, 99))).toBe(difficultyWeight(learning(0, 3)));
  });
});

describe("weighted shuffle", () => {
  it("keeps every item exactly once", () => {
    const items = ["a", "b", "c", "d"];
    expect(weightedShuffle(items, () => 1).sort()).toEqual(items);
  });

  it("usually puts a hard unit ahead of an easy one", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let hardFirst = 0;
    for (let run = 0; run < 1000; run += 1) {
      const order = weightedShuffle(["easy", "hard"], (item) => (item === "hard" ? 6 : 0.5), random);
      if (order[0] === "hard") hardFirst += 1;
    }
    // P(hard first) = 6 / (6 + 0.5) ≈ 0.92 for two items.
    expect(hardFirst).toBeGreaterThan(880);
    expect(hardFirst).toBeLessThan(960);
  });
});

describe("requeueing a missed unit", () => {
  it("brings it back a few cards later", () => {
    const queue = ["a", "b", "c", "d", "e", "f"];
    const result = requeueMissedUnit(queue, 0, "a")!;
    expect(result.indexOf("a", 1)).toBe(1 + RELEARN_GAP);
    expect(result).toHaveLength(queue.length + 1);
  });

  it("appends it after the last card when fewer than the gap remain", () => {
    expect(requeueMissedUnit(["a", "b", "c"], 1, "b")).toEqual(["a", "b", "c", "b"]);
  });

  it("does not bring back a card missed at the very end straight away", () => {
    expect(requeueMissedUnit(["a", "b"], 1, "b")).toBeNull();
  });
});

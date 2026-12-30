import { Timestamp, type DocumentSnapshot, type QuerySnapshot } from "firebase/firestore";

import {
  documentsIfKnown,
  snapshotCardPackState,
  snapshotFavorites,
  snapshotProgress,
  snapshotStudyDays,
} from "../src/lib/firebaseClient";

function snapshot(
  documents: Array<{ id: string; data: Record<string, unknown> }>,
): QuerySnapshot {
  return {
    docs: documents.map((document) => ({
      id: document.id,
      data: () => document.data,
    })),
  } as unknown as QuerySnapshot;
}

describe("Firebase progress snapshots", () => {
  it("keeps every legacy and neutral direction readable", () => {
    const directions = [
      "hanzi-es",
      "es-hanzi",
      "hanzi-meaning",
      "meaning-hanzi",
      "concept",
    ];
    const result = snapshotProgress(
      snapshot(
        directions.map((direction, index) => ({
          id: `FC00${index + 1}_${direction}`,
          data: {
            cardId: `FC00${index + 1}`,
            direction,
            status: "learning",
            clientUpdatedAt: Timestamp.fromMillis(index + 1),
            serverUpdatedAt: Timestamp.fromMillis(index + 2),
            schemaVersion: 1,
          },
        })),
      ),
    );

    expect(Object.values(result).map((entry) => entry.direction)).toEqual(directions);
  });
});

describe("Firebase review stage and recall count snapshots", () => {
  it("reads a positive review stage and ignores a missing or malformed one", () => {
    const base = {
      direction: "hanzi-meaning",
      status: "known",
      clientUpdatedAt: Timestamp.fromMillis(1),
      serverUpdatedAt: Timestamp.fromMillis(2),
      schemaVersion: 1,
    };
    const result = snapshotProgress(
      snapshot([
        { id: "FC001_hanzi-meaning", data: { ...base, cardId: "FC001", reviewStage: 2, lapses: 3, streak: 1 } },
        { id: "FC002_hanzi-meaning", data: { ...base, cardId: "FC002" } },
        { id: "FC003_hanzi-meaning", data: { ...base, cardId: "FC003", reviewStage: "x" } },
      ]),
    );
    expect(result["FC001::hanzi-meaning"]).toMatchObject({ reviewStage: 2, lapses: 3, streak: 1 });
    expect(result["FC002::hanzi-meaning"]).not.toHaveProperty("reviewStage");
    expect(result["FC003::hanzi-meaning"]).not.toHaveProperty("reviewStage");
  });

  it("reads the days that count toward mastery and ignores malformed ones", () => {
    const base = {
      direction: "hanzi-meaning", status: "learning", clientUpdatedAt: Timestamp.fromMillis(1),
      serverUpdatedAt: Timestamp.fromMillis(2), schemaVersion: 1,
    };
    const result = snapshotProgress(
      snapshot([
        { id: "FC001_hanzi-meaning", data: { ...base, cardId: "FC001", recallDays: ["2026-12-30"] } },
        { id: "FC002_hanzi-meaning", data: { ...base, cardId: "FC002", recallDays: "2026-12-30" } },
      ]),
    );
    expect(result["FC001::hanzi-meaning"].recallDays).toEqual(["2026-12-30"]);
    expect(result["FC002::hanzi-meaning"]).not.toHaveProperty("recallDays");
  });
});

describe("Firebase daily records", () => {
  const data = {
    day: "2026-12-25",
    source: "thisbrowser1",
    answered: 3,
    missed: 1,
    recalled: 2,
    mastered: 40,
    learning: 12,
    clientUpdatedAt: Timestamp.fromMillis(10),
    serverUpdatedAt: Timestamp.fromMillis(11),
    resetAt: Timestamp.fromMillis(5),
    schemaVersion: 2,
  };

  it("reads well-formed records and leaves out the rest", () => {
    const result = snapshotStudyDays(
      snapshot([
        { id: "2026-12-25_thisbrowser1", data },
        { id: "2026-12-24_thisbrowser1", data },
        { id: "2026-12-25_otherbrowser", data: { ...data, source: "otherbrowser", answered: "3" } },
      ]),
    );
    expect(result).toEqual({
      "2026-12-25_thisbrowser1": { ...data, clientUpdatedAt: 10, serverUpdatedAt: 11, resetAt: 5 },
    });
  });

  it("lets a learner start over while the database rules do not know them yet", async () => {
    const refused = Object.assign(new Error("refused"), { code: "permission-denied" });
    const offline = Object.assign(new Error("offline"), { code: "unavailable" });
    expect(await documentsIfKnown(Promise.reject(refused))).toEqual([]);
    await expect(documentsIfKnown(Promise.reject(offline))).rejects.toThrow("offline");
    expect(await documentsIfKnown(Promise.resolve(snapshot([{ id: "a", data }])))).toHaveLength(1);
  });
});

describe("Firebase favorite snapshots", () => {
  it("parses true favorites and false tombstones", () => {
    const result = snapshotFavorites(
      snapshot([
        {
          id: "FC001",
          data: {
            cardId: "FC001",
            favorite: true,
            clientUpdatedAt: Timestamp.fromMillis(10),
            serverUpdatedAt: Timestamp.fromMillis(11),
            schemaVersion: 1,
          },
        },
        {
          id: "FC002",
          data: {
            cardId: "FC002",
            favorite: false,
            clientUpdatedAt: Timestamp.fromMillis(20),
            serverUpdatedAt: null,
            schemaVersion: 1,
          },
        },
      ]),
    );

    expect(result.FC001.favorite).toBe(true);
    expect(result.FC001.serverUpdatedAt).toBe(11);
    expect(result.FC002.favorite).toBe(false);
  });

  it("ignores malformed records and mismatched document ids", () => {
    const result = snapshotFavorites(
      snapshot([
        {
          id: "wrong",
          data: {
            cardId: "FC001",
            favorite: true,
            clientUpdatedAt: Timestamp.fromMillis(10),
            schemaVersion: 1,
          },
        },
        {
          id: "FC002",
          data: {
            cardId: "FC002",
            favorite: "yes",
            clientUpdatedAt: Timestamp.fromMillis(20),
            schemaVersion: 1,
          },
        },
      ]),
    );

    expect(result).toEqual({});
  });
});

describe("Firebase card pack state", () => {
  it("parses an open-pack set and its reset boundary", () => {
    const result = snapshotCardPackState({
      exists: () => true,
      data: () => ({
        openPackIds: ["CP001", "CP003"],
        clientUpdatedAt: Timestamp.fromMillis(10),
        serverUpdatedAt: Timestamp.fromMillis(11),
        resetAt: Timestamp.fromMillis(5),
        schemaVersion: 1,
      }),
    } as unknown as DocumentSnapshot);

    expect(result).toEqual({
      openPackIds: ["CP001", "CP003"],
      clientUpdatedAt: 10,
      serverUpdatedAt: 11,
      resetAt: 5,
      schemaVersion: 1,
    });
  });

  it("ignores missing and malformed pack state", () => {
    expect(
      snapshotCardPackState({ exists: () => false } as unknown as DocumentSnapshot),
    ).toBeNull();
    expect(
      snapshotCardPackState({
        exists: () => true,
        data: () => ({
          openPackIds: ["wrong"],
          clientUpdatedAt: Timestamp.fromMillis(10),
          serverUpdatedAt: Timestamp.fromMillis(11),
          resetAt: Timestamp.fromMillis(0),
          schemaVersion: 1,
        }),
      } as unknown as DocumentSnapshot),
    ).toBeNull();
  });
});

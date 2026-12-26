import {
  writeCloudFavoritesBatch,
  writeCloudProgressBatch,
  writeCloudStudyDaysBatch,
} from "../src/lib/firebaseClient";

const batches: number[] = [];

vi.mock("../src/lib/firebaseAuth", () => ({ firebaseApp: () => ({}), firebaseEmulatorsEnabled: false }));
vi.mock("firebase/firestore", async (original) => ({
  ...(await original<typeof import("firebase/firestore")>()),
  initializeFirestore: () => ({}),
  memoryLocalCache: () => ({}),
  collection: () => ({}),
  doc: () => ({}),
  waitForPendingWrites: async () => undefined,
  // Refuses what Firestore refuses.
  writeBatch: () => {
    let writes = 0;
    return {
      set: () => { writes += 1; },
      commit: async () => {
        if (writes > 500) throw new Error("maximum 500 writes allowed per request");
        batches.push(writes);
      },
    };
  },
}));

const times = { clientUpdatedAt: 1, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2 as const };
const many = <T>(entry: (id: string) => T) =>
  Object.fromEntries(Array.from({ length: 620 }, (_, index) => {
    const id = `FC${String(index + 1).padStart(3, "0")}`;
    return [id, entry(id)];
  }));

// A guest can study more than one batch holds before signing in.
it.each<[string, () => Promise<void>]>([
  ["answers", () => writeCloudProgressBatch("alice", many((cardId) => ({
    ...times, cardId, direction: "hanzi-meaning", status: "known",
  })))],
  ["favorites", () => writeCloudFavoritesBatch("alice", many((cardId) => ({ ...times, cardId, favorite: true })))],
  ["daily records", () => writeCloudStudyDaysBatch("alice", many((source) => ({
    ...times, day: "2026-12-26", source, answered: 1, missed: 0, recalled: 1, mastered: 0, learning: 1,
  })))],
])("sends any number of %s, in as many batches as it takes", async (_, send) => {
  batches.length = 0;
  await send();
  expect(batches).toEqual([500, 120]);
});

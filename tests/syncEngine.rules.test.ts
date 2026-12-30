import { readFileSync } from "node:fs";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocs, Timestamp, writeBatch, type Firestore } from "firebase/firestore";

import { loadFlashcards } from "../src/data/loadFlashcards";
import type { CloudClient } from "../src/lib/firebaseLoader";
import { recordAnswer, type LearnerState } from "../src/lib/learnerState";
import type { ProgressEntry, ProgressMap } from "../src/types";

// The web's sync with the real rules and queries: a browser that comes back
// again and again, while the learner also studies on another device.

const cards = loadFlashcards();
const catalog = {
  cards,
  orderedPackIds: ["CP001"],
  packIdByCardId: Object.fromEntries(cards.map(({ id }) => [id, "CP001"])),
};
const OLD = 40;
const words = cards.filter(({ tipo }) => tipo !== "concepto").map(({ id }) => id);
const keyOf = (id: string) => `${id}::hanzi-meaning`;

let environment: RulesTestEnvironment;
let saved: Map<string, string>;

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-yuwenke-sync",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});
afterAll(() => environment.cleanup());

beforeEach(async () => {
  await environment.clearFirestore();
  saved = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    },
  });
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const batch = writeBatch(db);
    const hoursAgo = Date.now() - 3 * 60 * 60 * 1000;
    const times = { resetAt: Timestamp.fromMillis(0), clientUpdatedAt: Timestamp.fromMillis(hoursAgo) };
    batch.set(doc(db, "users/alice/state/cardPacks"), {
      ...times, openPackIds: ["CP001"], schemaVersion: 1, serverUpdatedAt: Timestamp.fromMillis(hoursAgo),
    });
    // Studied one card every two minutes.
    words.slice(0, OLD).forEach((id, index) => batch.set(doc(db, `users/alice/progress/${id}_hanzi-meaning`), {
      ...times, cardId: id, direction: "hanzi-meaning", status: "known", schemaVersion: 2,
      serverUpdatedAt: Timestamp.fromMillis(hoursAgo + index * 2 * 60 * 1000),
    }));
    await batch.commit();
  });
});
afterEach(() => vi.unstubAllGlobals());

/** The app's own modules, loaded anew as each page does, signed in as Alice. */
async function page() {
  vi.resetModules();
  const db = environment.authenticatedContext("alice", { auth_time: Math.floor(Date.now() / 1000) }).firestore();
  vi.doMock("../src/lib/firebaseAuth", () => ({ firebaseApp: () => ({}), firebaseEmulatorsEnabled: false }));
  vi.doMock("firebase/firestore", async (original) => ({
    ...(await original<typeof import("firebase/firestore")>()),
    initializeFirestore: () => db,
  }));
  const [cloud, { SyncEngine }, { localLearnerState }] = await Promise.all([
    import("../src/lib/firebaseClient"), import("../src/lib/syncEngine"), import("../src/lib/localLearnerState"),
  ]);
  return { cloud, SyncEngine, localLearnerState, db: db as unknown as Firestore };
}

async function visit() {
  const { cloud, SyncEngine, localLearnerState, db } = await page();
  const owner = {
    state: null as LearnerState | null,
    status: "",
    showState(state: LearnerState) { owner.state = state; },
    showSyncStatus(status: string) { owner.status = status; },
    sendingEnded: () => undefined,
    storageFailed: () => undefined,
  };
  let read: number | undefined;
  const sent: string[] = [];
  const client = {
    ...cloud,
    observeCloudProgress: (...[uid, onEntries, onError, since]: Parameters<typeof cloud.observeCloudProgress>) =>
      cloud.observeCloudProgress(uid, (entries, confirmed, pending) => {
        if (confirmed) read ??= Object.keys(entries).length;
        onEntries(entries, confirmed, pending);
      }, onError, since),
    writeCloudProgressBatch: (uid: string, entries: ProgressMap) => {
      sent.push(...Object.keys(entries));
      return cloud.writeCloudProgressBatch(uid, entries);
    },
  } as unknown as CloudClient;
  const engine = new SyncEngine("alice", client, catalog, owner);
  engine.start();
  const synced = () => vi.waitFor(() => expect(owner.status).toBe("synced"), { timeout: 5000 });
  await synced();
  return {
    engine, owner, sent, synced, db,
    read: () => read,
    studied: () => Object.keys(owner.state!.progress.entries).length,
    answer: (id: string) => engine.study((state) => recordAnswer(
      state, { cardId: id, direction: "hanzi-meaning", status: "known", outcome: "recalled" }, catalog, "thisbrowser",
    )),
    signOut() {
      engine.stop();
      localLearnerState.clearAccount("alice", { keepUnsent: true });
    },
  };
}

const answered = (id: string, resetAt = 0): ProgressMap => ({
  [keyOf(id)]: {
    cardId: id, direction: "hanzi-meaning", status: "learning", clientUpdatedAt: Date.now(), serverUpdatedAt: null,
    resetAt, schemaVersion: 2,
  } satisfies ProgressEntry,
});

const inTheAccount = async (db: Firestore) =>
  (await getDocs(collection(db, "users/alice/progress"))).docs.map(({ id }) => id.split("_")[0]).sort();

it("reads everything once, and later only what another device changed", async () => {
  const first = await visit();
  expect([first.read(), first.studied()]).toEqual([OLD, OLD]);
  first.engine.stop();

  const other = await page();
  await other.cloud.writeCloudProgressBatch("alice", { ...answered(words[0]), ...answered(words[OLD]) });

  const second = await visit();
  // The two new ones, and the last of the old ones again.
  expect([second.read(), second.studied()]).toEqual([3, OLD + 1]);
  expect(second.owner.state!.progress.entries[keyOf(words[0])].status).toBe("learning");
  expect(second.sent).toEqual([]);

  // Still open, it hears of the next one at once.
  await other.cloud.writeCloudProgressBatch("alice", answered(words[OLD + 1]));
  await vi.waitFor(() => expect(second.studied()).toBe(OLD + 2));

  second.answer(words[OLD + 2]);
  await second.synced();
  expect(await inTheAccount(second.db)).toHaveLength(OLD + 3);
  second.signOut();

  const third = await visit();
  expect([third.read(), third.studied()]).toEqual([OLD + 3, OLD + 3]);
  third.engine.stop();
});

it("does not bring back what another device deleted by starting over", async () => {
  const first = await visit();
  first.engine.stop();
  const other = await page();
  const { resetAt } = await other.cloud.resetCloudStudyState("alice", "CP001");
  await other.cloud.writeCloudProgressBatch("alice", answered(words[5], resetAt));

  const second = await visit();
  await vi.waitFor(() => expect(Object.keys(second.owner.state!.progress.entries)).toEqual([keyOf(words[5])]));
  await second.synced();
  expect(second.sent).toEqual([]);

  second.answer(words[6]);
  await second.synced();
  expect(await inTheAccount(second.db)).toEqual([words[5], words[6]]);
  second.engine.stop();
});

it("starts over while another device has the page open", async () => {
  const [here, other] = [await visit(), await page()];
  await other.cloud.resetCloudStudyState("alice", "CP001");
  await vi.waitFor(() => expect(here.studied()).toBe(0));
  here.answer(words[1]);
  await vi.waitFor(async () => expect(await inTheAccount(here.db)).toEqual([words[1]]));
  await here.synced();

  expect(await here.engine.startOver("CP001")).toBe(true);
  expect(here.studied()).toBe(0);
  expect(await inTheAccount(here.db)).toEqual([]);
  here.engine.stop();
});

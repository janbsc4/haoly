import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

let environment: RulesTestEnvironment;

const validData = (overrides: Record<string, unknown> = {}) => ({
  cardId: "FC001",
  direction: "hanzi-meaning",
  status: "learning",
  clientUpdatedAt: Timestamp.fromMillis(1000),
  serverUpdatedAt: serverTimestamp(),
  schemaVersion: 1,
  ...overrides,
});

const validFavoriteData = (overrides: Record<string, unknown> = {}) => ({
  cardId: "FC001",
  favorite: true,
  clientUpdatedAt: Timestamp.fromMillis(1000),
  serverUpdatedAt: serverTimestamp(),
  schemaVersion: 1,
  ...overrides,
});

const validPackState = (overrides: Record<string, unknown> = {}) => ({
  openPackIds: ["CP001"],
  clientUpdatedAt: Timestamp.fromMillis(1000),
  serverUpdatedAt: serverTimestamp(),
  resetAt: Timestamp.fromMillis(0),
  schemaVersion: 1,
  ...overrides,
});

const validResetAwareProgress = (overrides: Record<string, unknown> = {}) => ({
  ...validData(),
  resetAt: Timestamp.fromMillis(0),
  schemaVersion: 2,
  ...overrides,
});

const validStudyDay = (overrides: Record<string, unknown> = {}) => ({
  day: "2026-12-25",
  source: "thisbrowser1",
  answered: 10,
  missed: 3,
  recalled: 6,
  mastered: 40,
  learning: 12,
  clientUpdatedAt: Timestamp.fromMillis(1000),
  serverUpdatedAt: serverTimestamp(),
  resetAt: Timestamp.fromMillis(0),
  schemaVersion: 2,
  ...overrides,
});

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-yuwenke",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
});

afterAll(async () => {
  await environment.cleanup();
});

describe("Firestore progress rules", () => {
  it("denies unauthenticated reads and writes", async () => {
    const db = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "users/alice/progress/FC001_hanzi-meaning")));
    await assertFails(setDoc(doc(db, "users/alice/progress/FC001_hanzi-meaning"), validData()));
    await assertFails(getDoc(doc(db, "users/alice/favorites/FC001")));
    await assertFails(
      setDoc(doc(db, "users/alice/favorites/FC001"), validFavoriteData()),
    );
  });

  it("allows a user to create every neutral progress direction and list them", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    for (const direction of ["hanzi-meaning", "meaning-hanzi", "concept"]) {
      await assertSucceeds(
        setDoc(
          doc(db, `users/alice/progress/FC001_${direction}`),
          validData({ direction }),
        ),
      );
    }
    expect((await getDocs(collection(db, "users/alice/progress"))).size).toBe(3);
  });

  it("prevents access to another user's progress", async () => {
    const db = environment.authenticatedContext("bob").firestore();
    await assertFails(getDoc(doc(db, "users/alice/progress/FC001_hanzi-meaning")));
    await assertFails(setDoc(doc(db, "users/alice/progress/FC001_hanzi-meaning"), validData()));
    await assertFails(getDoc(doc(db, "users/alice/favorites/FC001")));
    await assertFails(
      setDoc(doc(db, "users/alice/favorites/FC001"), validFavoriteData()),
    );
  });

  it("accepts a review stage only on known units within the ladder", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/progress/FC001_hanzi-meaning");
    await assertSucceeds(setDoc(ref, validData({ status: "known", reviewStage: 2 })));
    await assertFails(setDoc(ref, validData({ status: "learning", reviewStage: 2 })));
    await assertFails(setDoc(ref, validData({ status: "known", reviewStage: 0 })));
    await assertFails(setDoc(ref, validData({ status: "known", reviewStage: 21 })));
    await assertFails(setDoc(ref, validData({ status: "known", reviewStage: "2" })));
  });

  it("accepts miss and recall counts within bounds", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/progress/FC001_hanzi-meaning");
    await assertSucceeds(setDoc(ref, validData({ lapses: 2, streak: 1 })));
    await assertSucceeds(setDoc(ref, validData({ status: "known", lapses: 3, reviewStage: 1 })));
    await assertFails(setDoc(ref, validData({ lapses: 0 })));
    await assertFails(setDoc(ref, validData({ streak: 1000 })));
    await assertFails(setDoc(ref, validData({ lapses: 1.5 })));
    await assertFails(setDoc(ref, validData({ streak: "1" })));
  });

  it("accepts up to two recall days, only on units still being learned", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/progress/FC001_hanzi-meaning");
    await assertSucceeds(setDoc(ref, validData({ streak: 1, recallDays: ["2026-12-28"] })));
    await assertSucceeds(setDoc(ref, validData({ streak: 2, recallDays: ["2026-12-28", "2026-12-30"] })));
    await assertFails(setDoc(ref, validData({ status: "known", recallDays: ["2026-12-28"] })));
    for (const recallDays of [[], ["2026-12-28", "2026-12-29", "2026-12-30"], ["yesterday"], [20261228], "2026-12-28"]) {
      await assertFails(setDoc(ref, validData({ recallDays })));
    }
  });

  it("requires the document id to match card and direction", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    await assertFails(setDoc(doc(db, "users/alice/progress/wrong"), validData()));
  });

  it("rejects missing, extra, malformed and client-authored server fields", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/progress/FC001_hanzi-meaning");
    const missing = validData();
    delete (missing as Record<string, unknown>).status;
    await assertFails(setDoc(ref, missing));
    await assertFails(setDoc(ref, validData({ extra: true })));
    await assertFails(setDoc(ref, validData({ direction: "sideways" })));
    await assertFails(setDoc(ref, validData({ cardId: "card-1" })));
    await assertFails(setDoc(ref, validData({ schemaVersion: "1" })));
    await assertFails(setDoc(ref, validData({ serverUpdatedAt: Timestamp.fromMillis(1000) })));
  });

  it("rejects legacy Spanish-coded direction writes after the neutral-direction release", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    await assertFails(
      setDoc(
        doc(db, "users/alice/progress/FC001_hanzi-es"),
        validData({ direction: "hanzi-es", clientUpdatedAt: Timestamp.fromMillis(1) }),
      ),
    );
    await assertFails(
      setDoc(
        doc(db, "users/alice/progress/FC001_es-hanzi"),
        validData({ direction: "es-hanzi", clientUpdatedAt: Timestamp.fromMillis(1) }),
      ),
    );
  });

  it("rejects stale updates and permits monotonic updates", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/progress/FC001_hanzi-meaning");
    await assertSucceeds(setDoc(ref, validData()));
    await assertFails(
      updateDoc(ref, validData({ clientUpdatedAt: Timestamp.fromMillis(999), status: "known" })),
    );
    await assertSucceeds(
      updateDoc(ref, validData({ clientUpdatedAt: Timestamp.fromMillis(1001), status: "known" })),
    );
  });

  it("rejects an entire batch when one progress entry is invalid", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "users/alice/progress/FC001_hanzi-meaning"), validData());
    batch.set(
      doc(db, "users/alice/progress/FC002_hanzi-meaning"),
      validData({ cardId: "FC002", direction: "invalid" }),
    );
    await assertFails(batch.commit());
  });

  it("allows owner-only favorite records and false tombstones", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/favorites/FC001");

    await assertSucceeds(setDoc(ref, validFavoriteData()));
    await assertSucceeds(getDocs(collection(db, "users/alice/favorites")));
    await assertSucceeds(
      updateDoc(
        ref,
        validFavoriteData({
          favorite: false,
          clientUpdatedAt: Timestamp.fromMillis(1001),
        }),
      ),
    );
  });

  it("validates favorite ids, fields, timestamps, and monotonic updates", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/favorites/FC001");
    await assertSucceeds(setDoc(ref, validFavoriteData()));

    await assertFails(
      setDoc(doc(db, "users/alice/favorites/wrong"), validFavoriteData()),
    );
    await assertFails(setDoc(ref, validFavoriteData({ favorite: "yes" })));
    await assertFails(setDoc(ref, validFavoriteData({ extra: true })));
    await assertFails(
      setDoc(
        ref,
        validFavoriteData({ serverUpdatedAt: Timestamp.fromMillis(1000) }),
      ),
    );
    await assertFails(
      updateDoc(
        ref,
        validFavoriteData({ clientUpdatedAt: Timestamp.fromMillis(999) }),
      ),
    );
  });

  it("merges open packs monotonically within the same reset boundary", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const ref = doc(db, "users/alice/state/cardPacks");
    await assertSucceeds(setDoc(ref, validPackState()));
    await assertSucceeds(
      setDoc(
        ref,
        validPackState({
          openPackIds: ["CP001", "CP003"],
          clientUpdatedAt: Timestamp.fromMillis(1001),
        }),
      ),
    );
    await assertFails(
      setDoc(
        ref,
        validPackState({
          openPackIds: ["CP001"],
          clientUpdatedAt: Timestamp.fromMillis(1002),
        }),
      ),
    );
  });

  it("requires reset-aware study writes to match the current reset boundary", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const stateRef = doc(db, "users/alice/state/cardPacks");
    const progressRef = doc(db, "users/alice/progress/FC001_hanzi-meaning");
    await assertSucceeds(setDoc(stateRef, validPackState()));
    await assertSucceeds(setDoc(progressRef, validResetAwareProgress()));
    await assertFails(
      setDoc(
        doc(db, "users/alice/progress/FC002_hanzi-meaning"),
        validResetAwareProgress({
          cardId: "FC002",
          resetAt: Timestamp.fromMillis(999),
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(db, "users/alice/progress/FC003_hanzi-meaning"),
        validData({ cardId: "FC003" }),
      ),
    );
  });

  it("allows an authoritative reset despite a future client clock and rejects stale writes", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    const stateRef = doc(db, "users/alice/state/cardPacks");
    await assertSucceeds(
      setDoc(
        stateRef,
        validPackState({
          clientUpdatedAt: Timestamp.fromDate(new Date("2100-01-01T00:00:00Z")),
        }),
      ),
    );
    await assertSucceeds(
      setDoc(
        stateRef,
        validPackState({
          openPackIds: ["CP001"],
          clientUpdatedAt: serverTimestamp(),
          resetAt: serverTimestamp(),
        }),
      ),
    );
    await assertFails(
      setDoc(
        doc(db, "users/alice/progress/FC001_hanzi-meaning"),
        validResetAwareProgress(),
      ),
    );
  });
});

describe("Firestore daily record rules", () => {
  const path = "users/alice/studyDays/2026-12-25_thisbrowser1";

  it("lets only the owner keep and read daily records, once the open packs exist", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    await assertFails(setDoc(doc(db, path), validStudyDay()));
    await assertSucceeds(setDoc(doc(db, "users/alice/state/cardPacks"), validPackState()));
    await assertSucceeds(setDoc(doc(db, path), validStudyDay()));
    await assertSucceeds(getDocs(collection(db, "users/alice/studyDays")));
    await assertSucceeds(deleteDoc(doc(db, path)));

    const mallory = environment.authenticatedContext("mallory").firestore();
    await assertFails(getDocs(collection(mallory, "users/alice/studyDays")));
    await assertFails(setDoc(doc(mallory, path), validStudyDay()));
  });

  it("lets counts go down, as undoing an answer does, but never takes an older record", async () => {
    const db = environment.authenticatedContext("alice").firestore();
    await setDoc(doc(db, "users/alice/state/cardPacks"), validPackState());
    await assertSucceeds(setDoc(doc(db, path), validStudyDay()));
    await assertSucceeds(setDoc(doc(db, path), validStudyDay({
      answered: 9, recalled: 5, clientUpdatedAt: Timestamp.fromMillis(1001),
    })));
    await assertFails(setDoc(doc(db, path), validStudyDay()));
  });

  it.each([
    ["another record's name", { day: "2026-12-24" }],
    ["a malformed day", { day: "25-12-2026" }],
    ["a name that could be personal", { source: "Jan's iPhone" }],
    ["more outcomes than answers", { missed: 5, recalled: 6 }],
    ["a negative count", { mastered: -1 }],
    ["a fractional count", { learning: 1.5 }],
    ["an absurd count", { answered: 100001 }],
    ["an extra field", { note: "x" }],
    ["a boundary from before a reset", { resetAt: Timestamp.fromMillis(5) }],
    ["the old schema", { schemaVersion: 1 }],
    ["a client-authored server time", { serverUpdatedAt: Timestamp.fromMillis(1000) }],
  ])("refuses %s", async (_reason, overrides) => {
    const db = environment.authenticatedContext("alice").firestore();
    await setDoc(doc(db, "users/alice/state/cardPacks"), validPackState());
    await assertFails(setDoc(doc(db, path), validStudyDay(overrides)));
  });
});

describe("Firestore account deletion rules", () => {
  const nowSeconds = () => Math.floor(Date.now() / 1000);
  const signedInAt = (uid: string, authTime: number) =>
    environment.authenticatedContext(uid, { auth_time: authTime }).firestore();
  const progressRef = (db: ReturnType<typeof signedInAt>) =>
    doc(db, "users/alice/progress/FC001_hanzi-meaning");
  const marker = (db: ReturnType<typeof signedInAt>) => doc(db, "users/alice/state/deletion");

  async function seedStudyData() {
    await environment.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, "users/alice/progress/FC001_hanzi-meaning"), validData());
      await setDoc(doc(db, "users/alice/favorites/FC001"), validFavoriteData());
      await setDoc(doc(db, "users/alice/studyDays/2026-12-25_thisbrowser1"), validStudyDay());
      await setDoc(doc(db, "users/alice/state/cardPacks"), validPackState());
    });
  }

  async function deleteAccountData(db: ReturnType<typeof signedInAt>) {
    const batch = writeBatch(db);
    batch.set(marker(db), { deletedAt: serverTimestamp() });
    batch.delete(doc(db, "users/alice/state/cardPacks"));
    await batch.commit();
  }

  it("lets a freshly signed-in learner delete the pack state together with the marker", async () => {
    await seedStudyData();
    const db = signedInAt("alice", nowSeconds());
    await assertSucceeds(deleteAccountData(db));
    await assertSucceeds(deleteDoc(doc(db, "users/alice/progress/FC001_hanzi-meaning")));
    await assertSucceeds(deleteDoc(doc(db, "users/alice/favorites/FC001")));
    await assertSucceeds(deleteDoc(doc(db, "users/alice/studyDays/2026-12-25_thisbrowser1")));
  });

  it("refuses to delete the pack state on its own", async () => {
    await seedStudyData();
    const db = signedInAt("alice", nowSeconds());
    await assertFails(deleteDoc(doc(db, "users/alice/state/cardPacks")));
  });

  it("refuses to delete the pack state with a marker from an earlier deletion", async () => {
    await seedStudyData();
    await environment.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(), "users/alice/state/deletion"),
        { deletedAt: Timestamp.fromMillis(1000) },
      );
    });
    const db = signedInAt("alice", nowSeconds());
    await assertFails(deleteDoc(doc(db, "users/alice/state/cardPacks")));
  });

  it("only accepts a marker holding the server time and nothing else", async () => {
    const db = signedInAt("alice", nowSeconds());
    await assertFails(setDoc(marker(db), { deletedAt: Timestamp.fromMillis(1000) }));
    await assertFails(setDoc(marker(db), { deletedAt: serverTimestamp(), reason: "x" }));
    await assertFails(setDoc(marker(db), {}));
    await assertSucceeds(setDoc(marker(db), { deletedAt: serverTimestamp() }));
  });

  it("refuses the marker to a sign-in older than ten minutes and to other users", async () => {
    const old = signedInAt("alice", nowSeconds() - 11 * 60);
    await assertFails(setDoc(marker(old), { deletedAt: serverTimestamp() }));
    const mallory = signedInAt("mallory", nowSeconds());
    await assertFails(setDoc(doc(mallory, "users/alice/state/deletion"), { deletedAt: serverTimestamp() }));
  });

  it("never lets a client delete the marker", async () => {
    const db = signedInAt("alice", nowSeconds());
    await assertSucceeds(setDoc(marker(db), { deletedAt: serverTimestamp() }));
    await assertFails(deleteDoc(marker(db)));
  });

  it("keeps a device that signed in before the deletion from recreating any study document", async () => {
    const staleSignIn = nowSeconds() - 60;
    const stale = signedInAt("alice", staleSignIn);
    await assertSucceeds(deleteAccountData(stale));

    await assertFails(setDoc(progressRef(stale), validData()));
    await assertFails(setDoc(doc(stale, "users/alice/favorites/FC001"), validFavoriteData()));
    await assertFails(setDoc(doc(stale, "users/alice/state/cardPacks"), validPackState()));
    await assertFails(setDoc(doc(stale, "users/alice/studyDays/2026-12-25_thisbrowser1"), validStudyDay()));
    await assertSucceeds(getDocs(collection(stale, "users/alice/progress")));
  });

  it("keeps a stale device from updating study documents that survived a partial deletion", async () => {
    await seedStudyData();
    const stale = signedInAt("alice", nowSeconds() - 60);
    await assertSucceeds(deleteAccountData(stale));
    await assertFails(setDoc(progressRef(stale), validData({ clientUpdatedAt: Timestamp.fromMillis(2000) })));
    await assertFails(
      setDoc(doc(stale, "users/alice/favorites/FC001"), validFavoriteData({ clientUpdatedAt: Timestamp.fromMillis(2000) })),
    );
  });

  it("lets the learner start clean after signing in again once deleting the Firebase user failed", async () => {
    const stale = signedInAt("alice", nowSeconds() - 60);
    await assertSucceeds(deleteAccountData(stale));

    const fresh = signedInAt("alice", nowSeconds() + 5);
    await assertSucceeds(setDoc(progressRef(fresh), validData()));
    await assertSucceeds(setDoc(doc(fresh, "users/alice/favorites/FC001"), validFavoriteData()));
    await assertSucceeds(setDoc(doc(fresh, "users/alice/state/cardPacks"), validPackState()));
  });

  it("does not affect learners who never deleted an account", async () => {
    const db = signedInAt("bob", nowSeconds() - 3600);
    await assertSucceeds(setDoc(doc(db, "users/bob/progress/FC001_hanzi-meaning"), validData()));
  });
});

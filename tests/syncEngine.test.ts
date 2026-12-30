import { loadFlashcards } from "../src/data/loadFlashcards";
import type { CloudClient } from "../src/lib/firebaseLoader";
import { recordAnswer, starCard, type LearnerState } from "../src/lib/learnerState";
import { localLearnerState } from "../src/lib/localLearnerState";
import { localProgress } from "../src/lib/localProgress";
import { localStudyDays, studyDaysSource } from "../src/lib/localStudyDays";
import { localDay, studyDayKey } from "../src/lib/studyDays";
import { READ_AGAIN_MS, STUDY_DAYS_DELAY_MS, SyncEngine, type SyncStatus } from "../src/lib/syncEngine";
import type { CardPackState, ProgressMap, StudyDay, StudyDayMap } from "../src/types";

const catalog = {
  cards: loadFlashcards(),
  orderedPackIds: ["CP001", "CP002"],
  packIdByCardId: { FC001: "CP001", FC002: "CP002" },
};

const packs = (resetAt = 0): CardPackState => ({
  openPackIds: ["CP001"], clientUpdatedAt: resetAt, serverUpdatedAt: null, resetAt, schemaVersion: 1,
});

const progress = (cardId: string, serverUpdatedAt: number | null, resetAt = 0): ProgressMap => ({
  [`${cardId}::hanzi-meaning`]: {
    cardId, direction: "hanzi-meaning", status: "known", clientUpdatedAt: 700, serverUpdatedAt, resetAt, schemaVersion: 2,
  },
});

function day(source: string, overrides: Partial<StudyDay> = {}): StudyDayMap {
  const on = overrides.day ?? "2026-12-20";
  return {
    [studyDayKey(on, source)]: {
      day: on, source, answered: 5, missed: 1, recalled: 4, mastered: 3, learning: 2,
      clientUpdatedAt: 100, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2, ...overrides,
    },
  };
}

type Tell<Cloud> = (cloud: Cloud, serverConfirmed?: boolean, pendingWrites?: boolean) => void;

/** One visit of a signed-in learner, whose account says what the test makes it say. */
function visit() {
  const since: Record<string, number | undefined> = {};
  const tell = {} as { progress: Tell<ProgressMap>; favorites: Tell<object>; studyDays: Tell<StudyDayMap>; packs: Tell<CardPackState> };
  const observe = (kind: keyof typeof tell) =>
    vi.fn((_uid: string, onCloud: (cloud: never, confirmed: boolean, pending: boolean) => void, _onError: unknown, from?: number) => {
      since[kind] = from;
      tell[kind] = (cloud, confirmed = true, pending = false) => onCloud(cloud as never, confirmed, pending);
      return () => undefined;
    });
  const cloud = {
    observeCloudProgress: observe("progress"),
    observeCloudFavorites: observe("favorites"),
    observeCloudStudyDays: observe("studyDays"),
    observeCloudCardPackState: observe("packs"),
    mergeCloudCardPackState: vi.fn(async (_uid, own: CardPackState) => own),
    resetCloudStudyState: vi.fn(async () => packs(900)),
    writeCloudProgressBatch: vi.fn(async () => undefined),
    writeCloudFavoritesBatch: vi.fn(async () => undefined),
    writeCloudStudyDaysBatch: vi.fn<CloudClient["writeCloudStudyDaysBatch"]>(async () => undefined),
  };
  const owner = {
    state: null as LearnerState | null,
    status: "syncing" as SyncStatus,
    showState(state: LearnerState) { owner.state = state; },
    showSyncStatus(status: SyncStatus) { owner.status = status; },
    sendingEnded: vi.fn(),
    storageFailed: vi.fn(),
  };
  const engine = new SyncEngine("alice", cloud as unknown as CloudClient, catalog, owner);
  engine.start();
  /** The account says all there is, after which the visit is synced. */
  const hearRest = async (resetAt = 0, entries: ProgressMap = {}) => {
    tell.packs(packs(resetAt));
    tell.progress(entries);
    tell.favorites({});
    await vi.advanceTimersByTimeAsync(0);
    expect(owner.status).toBe("synced");
  };
  return {
    cloud, engine, owner, since, tell, hearRest,
    days: () => owner.state!.studyDays.entries,
    answer: (outcome: "recalled" | "missed" = "recalled") => engine.study((state) => recordAnswer(
      state, { cardId: "FC001", direction: "hanzi-meaning", status: "known", outcome }, catalog, studyDaysSource(),
    )),
    sentDays: () => cloud.writeCloudStudyDaysBatch.mock.calls.map(([, days]) => days),
  };
}

const todaysKey = () => studyDayKey(localDay(Date.now()), studyDaysSource());
const wait = (ms = STUDY_DAYS_DELAY_MS) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("reading only what changed", () => {
  const time = 5_000_000;

  it("asks for everything on the first visit and for what changed since on the next", async () => {
    const first = visit();
    expect(first.since).toMatchObject({ progress: 0, favorites: 0, studyDays: 0 });
    await first.hearRest();
    first.tell.progress(progress("FC001", time));
    first.tell.studyDays(day("otherdevice", { serverUpdatedAt: time + 1 }));
    first.engine.stop();

    const second = visit();
    expect(second.since).toMatchObject({
      progress: time - READ_AGAIN_MS, favorites: 0, studyDays: time + 1 - READ_AGAIN_MS,
    });
    await second.hearRest(0, progress("FC001", time));
    expect(second.owner.state!.progress.entries).toEqual(progress("FC001", time));
    expect(second.cloud.writeCloudProgressBatch).toHaveBeenCalledExactlyOnceWith("alice", {});
  });

  it("asks again for what the browser had no room to save", async () => {
    const first = visit();
    await first.hearRest();
    first.tell.progress(progress("FC001", time));
    const full = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new DOMException("Storage full", "QuotaExceededError");
    });
    first.tell.progress({ ...progress("FC001", time), ...progress("FC002", time * 2) });
    full.mockRestore();
    expect(first.owner.storageFailed).toHaveBeenCalled();
    first.engine.stop();
    // Only the text in storage outlives the page.
    const saved = JSON.parse(window.localStorage.getItem("yuwenke:user-progress:v1:alice")!) as object;
    expect(saved).toMatchObject({ cursor: time, entries: progress("FC001", time) });
    expect(saved).not.toHaveProperty(["entries", "FC002::hanzi-meaning"]);
    localLearnerState.clearAccount("alice", { keepUnsent: false });
  });

  it("asks again for what a tab that had not heard of it overwrote", async () => {
    const [behind, ahead] = [visit(), visit()];
    await behind.hearRest();
    await ahead.hearRest();
    behind.tell.progress(progress("FC001", time));
    ahead.tell.progress({ ...progress("FC001", time), ...progress("FC002", time * 2) });
    expect(localProgress.readCursor("alice")).toBe(time * 2);

    behind.answer();
    expect(localProgress.readUser("alice").value).not.toHaveProperty(["FC002::hanzi-meaning"]);
    expect(localProgress.readCursor("alice")).toBe(time);
  });

  it("takes in entries that arrive before the reset they belong to", async () => {
    const { owner, tell, hearRest } = visit();
    await hearRest();
    tell.progress(progress("FC001", time, 600));
    expect(owner.state!.progress.entries).toEqual({});
    tell.packs(packs(600));
    expect(owner.state!.progress.entries).toEqual(progress("FC001", time, 600));
    expect(localProgress.readCursor("alice")).toBe(time);
  });
});

describe("Study Days", () => {
  it("joins a guest's with those of other devices", async () => {
    localStudyDays.writeGuest(day("guestbrowser"));
    const { days, hearRest, sentDays, tell } = visit();
    tell.studyDays(day("otherdevice"));
    expect(Object.keys(days()).sort()).toEqual(["2026-12-20_guestbrowser", "2026-12-20_otherdevice"]);
    await hearRest();
    expect(localStudyDays.readGuest().value).toEqual({});
    await wait();
    expect(sentDays()).toEqual([day("guestbrowser")]);
    expect(localStudyDays.readOutbox("alice").value).toEqual({});
  });

  it("go up a few answers at a time, and only once the rest has arrived", async () => {
    const { answer, hearRest, sentDays } = visit();
    answer();
    await wait();
    expect(sentDays()).toEqual([]);
    answer("missed");
    await hearRest();
    await wait();
    expect(sentDays()).toHaveLength(1);
    expect(sentDays()[0][todaysKey()]).toMatchObject({ answered: 2, missed: 1, recalled: 1 });
  });

  it("stay here when the account refuses them, without a word, until the next answer", async () => {
    const { answer, cloud, hearRest, owner, sentDays, tell } = visit();
    await hearRest();
    cloud.writeCloudStudyDaysBatch.mockImplementationOnce(async (_uid, days) => {
      // Firestore says what the server has once more before it reports the refusal.
      tell.studyDays({}, true);
      expect(days).toHaveProperty([todaysKey()]);
      throw new Error("permission-denied");
    });
    answer();
    await wait(STUDY_DAYS_DELAY_MS * 5);
    expect(sentDays()).toHaveLength(1);
    expect(owner.status).toBe("synced");
    expect(owner.sendingEnded).not.toHaveBeenCalledWith(false);
    expect(localStudyDays.readOutbox("alice").value).toHaveProperty([todaysKey()]);
    answer();
    await wait();
    expect(localStudyDays.readOutbox("alice").value).toEqual({});
  });

  it("count on from what another tab saved", async () => {
    const [first, second] = [visit(), visit()];
    await first.hearRest();
    await second.hearRest();
    first.answer();
    second.answer();
    expect(second.days()[todaysKey()].answered).toBe(2);
  });

  it("from before the account started over elsewhere are dropped", async () => {
    const { answer, days, hearRest, tell } = visit();
    await hearRest();
    tell.studyDays(day("otherdevice"));
    answer();
    const resetAt = Date.now() - 1;
    tell.packs(packs(resetAt));
    expect(days()).toEqual({});
    expect(localStudyDays.readUser("alice").value).toEqual({});
    expect(localStudyDays.readOutbox("alice").value).toEqual({});
    tell.studyDays({ ...day("otherdevice"), ...day("newerdevice", { resetAt }) });
    expect(Object.keys(days())).toEqual(["2026-12-20_newerdevice"]);
  });

  it("of a guest stay when the account turns out to have been reset before them", async () => {
    localStudyDays.writeGuest({
      ...day("guestbrowser", { clientUpdatedAt: 600 }),
      ...day("guestbrowser", { day: "2026-12-19", clientUpdatedAt: 400 }),
    });
    const { days, hearRest, tell } = visit();
    await hearRest(500);
    const kept = day("guestbrowser", { clientUpdatedAt: 600, resetAt: 500 });
    expect(days()).toEqual(kept);
    expect(localStudyDays.readOutbox("alice").value).toEqual(kept);

    // From then on they are the account's own, and go when it is reset again.
    tell.packs(packs(550));
    expect(days()).toEqual({});
  });
});

it("does nothing more once stopped", async () => {
  const { answer, cloud, engine, hearRest, owner, tell } = visit();
  await hearRest();
  answer();
  await wait(0);
  engine.stop();
  const { state } = owner;
  tell.progress(progress("FC002", 800));
  await engine.send();
  await wait();
  expect(owner.state).toBe(state);
  expect(cloud.writeCloudStudyDaysBatch).not.toHaveBeenCalled();
});

it("keeps sending what changed while it was sending", async () => {
  const { cloud, engine, hearRest, owner } = visit();
  await hearRest();
  let finish: () => void = () => undefined;
  cloud.writeCloudFavoritesBatch.mockClear();
  cloud.writeCloudFavoritesBatch.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve(undefined); }));
  engine.study((state) => starCard(state, "FC001", true));
  await wait(0);
  engine.study((state) => starCard(state, "FC001", false));
  expect(cloud.writeCloudFavoritesBatch).toHaveBeenCalledTimes(1);
  finish();
  await wait(0);
  expect(cloud.writeCloudFavoritesBatch).toHaveBeenLastCalledWith("alice", { FC001: owner.state!.favorites.entries.FC001 });
  expect(owner.state!.favorites.entries.FC001.favorite).toBe(false);
  expect(owner.status).toBe("synced");
});

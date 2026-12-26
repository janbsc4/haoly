import { act, renderHook, waitFor } from "@testing-library/react";

import { SEND_DELAY_MS, useStudyDays } from "../src/hooks/useStudyDays";
import type { ProgressSyncFirebaseClient } from "../src/lib/firebaseLoader";
import { localStudyDays, studyDaysSource } from "../src/lib/localStudyDays";
import { localDay, studyDayKey } from "../src/lib/studyDays";
import type { Flashcard, ProgressMap, StudyDay, StudyDayMap } from "../src/types";

const cards = [{ id: "FC001", tipo: "palabra" }] as Flashcard[];
const known: ProgressMap = {
  "FC001::hanzi-meaning": {
    cardId: "FC001", direction: "hanzi-meaning", status: "known", clientUpdatedAt: Date.now(),
    serverUpdatedAt: null, resetAt: 0, schemaVersion: 2,
  },
};

function record(source: string, overrides: Partial<StudyDay> = {}): StudyDayMap {
  const day = overrides.day ?? "2026-12-20";
  return {
    [studyDayKey(day, source)]: {
      day, source, answered: 5, missed: 1, recalled: 4, mastered: 3, learning: 2,
      clientUpdatedAt: 100, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2, ...overrides,
    },
  };
}

function account(write = vi.fn<(uid: string, days: StudyDayMap) => Promise<void>>(async () => undefined)) {
  let publish: (days: StudyDayMap, confirmed: boolean, pending: boolean) => void = () => undefined;
  const client = {
    observeCloudStudyDays: vi.fn((_uid, onDays) => {
      publish = onDays;
      return () => undefined;
    }),
    writeCloudStudyDaysBatch: write,
  } as unknown as ProgressSyncFirebaseClient;
  const load = async () => client;
  const hook = renderHook(
    (props: { uid: string | null; resetAt: number; synced: boolean }) =>
      useStudyDays({ cards, loadFirebaseClient: load, restarts: 0, ...props }),
    { initialProps: { uid: null as string | null, resetAt: 0, synced: false } },
  );
  return {
    ...hook,
    client,
    write,
    publish: (days: StudyDayMap, confirmed = true, pending = false) => act(() => publish(days, confirmed, pending)),
    async signIn(resetAt = 0) {
      hook.rerender({ uid: "alice", resetAt, synced: false });
      await waitFor(() => expect(client.observeCloudStudyDays).toHaveBeenCalled());
    },
  };
}

const todaysKey = () => studyDayKey(localDay(Date.now()), studyDaysSource());

afterEach(() => vi.useRealTimers());

describe("daily records", () => {
  it("keeps a guest's answers on this device only", () => {
    const { result, client } = account();
    act(() => result.current.recordStudyDay({}, known, "recalled"));
    expect(localStudyDays.readGuest().value[todaysKey()]).toMatchObject({ answered: 1, recalled: 1, mastered: 1 });
    expect(client.observeCloudStudyDays).not.toHaveBeenCalled();
  });

  it("moves a guest's records into the account and joins those of other devices", async () => {
    localStudyDays.writeGuest(record("guestbrowser"));
    const hook = account();
    await hook.signIn();
    vi.useFakeTimers();
    expect(localStudyDays.readGuest().value).toEqual({});
    hook.publish(record("otherdevice"));
    expect(Object.keys(hook.result.current.studyDays).sort()).toEqual([
      "2026-12-20_guestbrowser", "2026-12-20_otherdevice",
    ]);

    hook.rerender({ uid: "alice", resetAt: 0, synced: true });
    hook.publish(record("otherdevice"));
    await act(() => vi.advanceTimersByTimeAsync(SEND_DELAY_MS * 2));
    expect(hook.write).toHaveBeenCalledTimes(1);
    expect(Object.keys(hook.write.mock.calls[0][1])).toEqual(["2026-12-20_guestbrowser"]);
    expect(localStudyDays.readOutbox("alice").value).toEqual({});
  });

  it("sends a few answers together, and only once the rest of the study state has arrived", async () => {
    const hook = account();
    await hook.signIn();
    vi.useFakeTimers();
    act(() => hook.result.current.recordStudyDay({}, known, "recalled"));
    await act(() => vi.advanceTimersByTimeAsync(SEND_DELAY_MS));
    expect(hook.write).not.toHaveBeenCalled();
    act(() => hook.result.current.recordStudyDay(known, known, "missed"));
    hook.rerender({ uid: "alice", resetAt: 0, synced: true });
    await act(() => vi.advanceTimersByTimeAsync(SEND_DELAY_MS));
    expect(hook.write).toHaveBeenCalledTimes(1);
    expect(hook.write.mock.calls[0][1][todaysKey()]).toMatchObject({ answered: 2, missed: 1, recalled: 1 });
  });

  it("keeps what the account refuses and tries again after the next answer", async () => {
    const hook = account(vi.fn().mockRejectedValueOnce(new Error("permission-denied")).mockResolvedValue(undefined));
    await hook.signIn();
    vi.useFakeTimers();
    hook.rerender({ uid: "alice", resetAt: 0, synced: true });
    act(() => hook.result.current.recordStudyDay({}, known, "recalled"));
    await act(() => vi.advanceTimersByTimeAsync(SEND_DELAY_MS));
    expect(localStudyDays.readOutbox("alice").value[todaysKey()]).toBeDefined();
    act(() => hook.result.current.recordStudyDay(known, known, "recalled"));
    await act(() => vi.advanceTimersByTimeAsync(SEND_DELAY_MS));
    expect(localStudyDays.readOutbox("alice").value).toEqual({});
  });

  it("drops everything from before the account started over elsewhere", async () => {
    const hook = account();
    await hook.signIn();
    hook.publish(record("otherdevice"));
    act(() => hook.result.current.recordStudyDay({}, known, "recalled"));
    hook.rerender({ uid: "alice", resetAt: 500, synced: false });
    expect(hook.result.current.studyDays).toEqual({});
    expect(localStudyDays.readUser("alice").value).toEqual({});
    expect(localStudyDays.readOutbox("alice").value).toEqual({});
    hook.publish({ ...record("otherdevice"), ...record("newer", { resetAt: 500 }) });
    expect(Object.keys(hook.result.current.studyDays)).toEqual(["2026-12-20_newer"]);
  });

  it("keeps a guest's records when the account turns out to have been reset before them", async () => {
    localStudyDays.writeGuest({
      ...record("guestbrowser", { clientUpdatedAt: 600 }),
      ...record("guestbrowser", { day: "2026-12-19", clientUpdatedAt: 400 }),
    });
    const hook = account();
    await hook.signIn();
    hook.rerender({ uid: "alice", resetAt: 500, synced: true });
    const kept = record("guestbrowser", { clientUpdatedAt: 600, resetAt: 500 });
    expect(hook.result.current.studyDays).toEqual(kept);
    expect(localStudyDays.readOutbox("alice").value).toEqual(kept);

    // From then on they are the account's own, and go when it is reset again.
    hook.rerender({ uid: "alice", resetAt: 550, synced: true });
    expect(hook.result.current.studyDays).toEqual({});
  });

  it("forgets the learner on signing out but keeps what was not sent, under the old name", async () => {
    const hook = account();
    await hook.signIn();
    act(() => hook.result.current.recordStudyDay({}, known, "recalled"));
    const sentAs = todaysKey();
    act(() => hook.result.current.forgetStudyDays({ keepUnsent: true }));
    expect(hook.result.current.studyDays).toEqual({});
    expect(localStudyDays.readUser("alice").value).toEqual({});
    expect(Object.keys(localStudyDays.readOutbox("alice").value)).toEqual([sentAs]);
    expect(todaysKey()).not.toBe(sentAs);
  });
});

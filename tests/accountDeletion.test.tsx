import { act, renderHook, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";

import { loadFlashcards } from "../src/data/loadFlashcards";
import {
  useProgressSync,
  type ProgressSyncFirebaseClient,
} from "../src/hooks/useProgressSync";
import { saveConversation } from "../src/lib/conversation";
import { localProgress } from "../src/lib/localProgress";

const options = {
  cards: loadFlashcards(),
  orderedPackIds: ["CP001", "CP002"],
  packIdByCardId: { FC001: "CP001", FC002: "CP002" },
};

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toUTCString();

function accountUser(signedInMinutesAgo: number) {
  return {
    uid: "alice",
    displayName: "Alice",
    email: "alice@example.com",
    getIdTokenResult: vi.fn(async () => ({
      token: "fresh-token",
      authTime: minutesAgo(signedInMinutesAgo),
    })),
  } as unknown as User;
}

function setUp({
  signedInMinutesAgo = 1,
  beforeAccountDeleted,
  overrides = {},
}: {
  signedInMinutesAgo?: number;
  beforeAccountDeleted?: (idToken: string) => Promise<void>;
  overrides?: Partial<ProgressSyncFirebaseClient>;
} = {}) {
  const calls: string[] = [];
  const unsubscribe = vi.fn(() => calls.push("stop listeners"));
  const user = accountUser(signedInMinutesAgo);
  const client: ProgressSyncFirebaseClient = {
    observeAuth: vi.fn((onUser) => {
      onUser(user);
      return () => undefined;
    }),
    observeCloudProgress: vi.fn(() => unsubscribe),
    observeCloudFavorites: vi.fn(() => unsubscribe),
    observeCloudCardPackState: vi.fn(() => unsubscribe),
    mergeCloudCardPackState: vi.fn(async (_uid, localState) => localState),
    resetCloudStudyState: vi.fn(),
    signInWithGoogle: vi.fn(),
    signOutFromFirebase: vi.fn(),
    writeCloudProgressBatch: vi.fn(async () => undefined),
    writeCloudFavoritesBatch: vi.fn(async () => undefined),
    observeCloudStudyDays: vi.fn(() => unsubscribe),
    writeCloudStudyDaysBatch: vi.fn(async () => undefined),
    deleteCloudStudyData: vi.fn(async () => void calls.push("delete study data")),
    deleteAuthUser: vi.fn(async () => void calls.push("delete user")),
    ...overrides,
  };
  const hook = renderHook(() =>
    useProgressSync(
      { ...options, beforeAccountDeleted },
      { firebaseConfigured: true, loadFirebaseClient: async () => client },
    ),
  );
  return { ...hook, client, calls, user };
}

async function signedIn(hook: ReturnType<typeof setUp>) {
  await waitFor(() => expect(hook.result.current.user).not.toBeNull());
  await waitFor(() => expect(hook.client.observeCloudCardPackState).toHaveBeenCalled());
}

describe("deleting an account", () => {
  it("stops syncing, deletes study data, then the user, and leaves a fresh guest with nothing local", async () => {
    const before = vi.fn(async () => void hook.calls.push("before hook"));
    const hook = setUp({ beforeAccountDeleted: before });
    await signedIn(hook);
    localProgress.writeOutbox("alice", {
      "FC001::hanzi-meaning": {
        cardId: "FC001", direction: "hanzi-meaning", status: "learning",
        clientUpdatedAt: 10, serverUpdatedAt: null, schemaVersion: 1,
      },
    });
    saveConversation("alice", "es", {
      version: 1, sessionId: "s", topic: "", targetCardIds: [],
      turns: [{ user: "hola", reply: {} as never }],
    });

    let outcome = "";
    await act(async () => { outcome = await hook.result.current.deleteAccount(); });

    expect(outcome).toBe("deleted");
    expect(before).toHaveBeenCalledWith("fresh-token");
    expect(hook.calls).toEqual([
      "before hook", "stop listeners", "stop listeners", "stop listeners", "stop listeners",
      "delete study data", "delete user",
    ]);
    expect(hook.result.current.user).toBeNull();
    expect(hook.result.current.notice).toBe("accountDeleted");
    expect(localProgress.readOutbox("alice").value).toEqual({});
    expect(window.localStorage.getItem("yuwenke:conversation:v1:alice:es")).toBeNull();
    expect(window.localStorage.getItem("yuwenke:signed-in:v1")).toBeNull();
  });

  it("asks for a new sign-in first when the current one is too old, without touching anything", async () => {
    const hook = setUp({ signedInMinutesAgo: 30 });
    await signedIn(hook);

    let outcome = "";
    await act(async () => { outcome = await hook.result.current.deleteAccount(); });

    expect(outcome).toBe("needs-recent-sign-in");
    expect(hook.calls).toEqual([]);
    expect(hook.result.current.user).not.toBeNull();
  });

  it("deletes nothing when the before-deletion hook fails, so the learner can retry", async () => {
    const hook = setUp({ beforeAccountDeleted: async () => { throw new Error("worker down"); } });
    await signedIn(hook);

    let outcome = "";
    await act(async () => { outcome = await hook.result.current.deleteAccount(); });

    expect(outcome).toBe("failed");
    expect(hook.calls).toEqual([]);
    expect(hook.result.current.user).not.toBeNull();
  });

  it("keeps the account and local data when deleting study data fails, and resumes syncing", async () => {
    const hook = setUp({
      overrides: { deleteCloudStudyData: vi.fn(async () => { throw new Error("offline"); }) },
    });
    await signedIn(hook);
    const subscriptions = vi.mocked(hook.client.observeCloudProgress).mock.calls.length;

    let outcome = "";
    await act(async () => { outcome = await hook.result.current.deleteAccount(); });

    expect(outcome).toBe("failed");
    expect(hook.client.deleteAuthUser).not.toHaveBeenCalled();
    expect(hook.result.current.user).not.toBeNull();
    await waitFor(() =>
      expect(vi.mocked(hook.client.observeCloudProgress).mock.calls.length).toBeGreaterThan(subscriptions),
    );
  });

  it("reports an incomplete deletion when the Firebase user could not be removed", async () => {
    const hook = setUp({
      overrides: { deleteAuthUser: vi.fn(async () => { throw new Error("network"); }) },
    });
    await signedIn(hook);

    let outcome = "";
    await act(async () => { outcome = await hook.result.current.deleteAccount(); });

    expect(outcome).toBe("incomplete");
    expect(hook.client.deleteCloudStudyData).toHaveBeenCalledWith("alice");
    expect(hook.result.current.user).not.toBeNull();
  });
});

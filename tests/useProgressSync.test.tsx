import { act, renderHook, waitFor } from "@testing-library/react";
import type { User } from "firebase/auth";

import {
  useProgressSync,
  type ProgressSyncFirebaseClient,
} from "../src/hooks/useProgressSync";
import { loadFlashcards } from "../src/data/loadFlashcards";
import { guestDiscardedAt, signInWithGuest } from "../src/lib/guestStudy";
import { localCardPacks } from "../src/lib/localCardPacks";
import { localFavorites } from "../src/lib/localFavorites";
import { localProgress } from "../src/lib/localProgress";
import { localStudyDays } from "../src/lib/localStudyDays";
import { createStudyUnits, unitKey, visibleUnits } from "../src/lib/study";
import type { CardPackState, FavoriteEntry, ProgressEntry } from "../src/types";

const user = {
  uid: "alice",
  displayName: "Alice",
  email: "alice@example.com",
} as User;

const options = {
  cards: loadFlashcards(),
  orderedPackIds: ["CP001", "CP002"],
  packIdByCardId: { FC001: "CP001", FC002: "CP002" },
};

function packState(
  openPackIds = ["CP001"],
  resetAt = 0,
  clientUpdatedAt = 10,
): CardPackState {
  return {
    openPackIds,
    clientUpdatedAt,
    serverUpdatedAt: null,
    resetAt,
    schemaVersion: 1,
  };
}

function progressEntry(): ProgressEntry {
  return {
    cardId: "FC001",
    direction: "hanzi-es",
    status: "learning",
    clientUpdatedAt: 10,
    serverUpdatedAt: null,
    schemaVersion: 1,
  };
}

function favoriteEntry(): FavoriteEntry {
  return {
    cardId: "FC002",
    favorite: true,
    clientUpdatedAt: 11,
    serverUpdatedAt: null,
    schemaVersion: 1,
  };
}

interface AdapterControls {
  client: ProgressSyncFirebaseClient;
  publishProgress: (
    progress: Record<string, ProgressEntry>,
    serverConfirmed?: boolean,
    pendingWrites?: boolean,
  ) => void;
  publishPackState: (state: CardPackState) => void;
  publishFavorites: (
    favorites: Record<string, FavoriteEntry>,
    serverConfirmed?: boolean,
    pendingWrites?: boolean,
  ) => void;
}

function firebaseAdapter(
  overrides: Partial<ProgressSyncFirebaseClient> = {},
): AdapterControls {
  let progressObserver:
    | Parameters<ProgressSyncFirebaseClient["observeCloudProgress"]>[1]
    | null = null;
  let packStateObserver:
    | Parameters<ProgressSyncFirebaseClient["observeCloudCardPackState"]>[1]
    | null = null;
  let favoritesObserver:
    | Parameters<ProgressSyncFirebaseClient["observeCloudFavorites"]>[1]
    | null = null;

  const client: ProgressSyncFirebaseClient = {
    observeAuth: vi.fn((onUser) => {
      onUser(user);
      return () => undefined;
    }),
    observeCloudProgress: vi.fn((_uid, onProgress) => {
      progressObserver = onProgress;
      return () => undefined;
    }),
    observeCloudFavorites: vi.fn((_uid, onFavorites) => {
      favoritesObserver = onFavorites;
      return () => undefined;
    }),
    observeCloudCardPackState: vi.fn((_uid, onState) => {
      packStateObserver = onState;
      return () => undefined;
    }),
    deleteAuthUser: vi.fn(async () => undefined),
    deleteCloudStudyData: vi.fn(async () => undefined),
    mergeCloudCardPackState: vi.fn(async (_uid, localState) => localState),
    resetCloudStudyState: vi.fn(async () => packState(["CP001"], 100, 100)),
    signInWithGoogle: vi.fn(async () => user),
    signOutFromFirebase: vi.fn(async () => undefined),
    writeCloudProgressBatch: vi.fn(async () => undefined),
    writeCloudFavoritesBatch: vi.fn(async () => undefined),
    observeCloudStudyDays: vi.fn(() => () => undefined),
    writeCloudStudyDaysBatch: vi.fn(async () => undefined),
    ...overrides,
  };

  return {
    client,
    publishProgress: (progress, serverConfirmed = true, pendingWrites = false) =>
      progressObserver?.(progress, serverConfirmed, pendingWrites),
    publishPackState: (state) => packStateObserver?.(state, true, false),
    publishFavorites: (favorites, serverConfirmed = true, pendingWrites = false) =>
      favoritesObserver?.(favorites, serverConfirmed, pendingWrites),
  };
}

function renderAuthenticatedSync(client: ProgressSyncFirebaseClient) {
  return renderHook(() =>
    useProgressSync(options, {
      firebaseConfigured: true,
      loadFirebaseClient: async () => client,
    }),
  );
}

describe("authenticated progress synchronization", () => {
  it("uses the header state without a success notice and waits for every cloud snapshot before showing synced", async () => {
    const { client, publishProgress, publishFavorites, publishPackState } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.writeCloudFavoritesBatch).toHaveBeenCalled());
    await waitFor(() => expect(localCardPacks.readOutbox("alice").value).toBeNull());
    expect(result.current.syncState).toBe("syncing");
    expect(result.current.notice).toBeNull();

    act(() => {
      publishPackState(packState());
      publishProgress({}, false);
      publishFavorites({});
    });
    expect(result.current.syncState).toBe("syncing");

    act(() => publishProgress({}));
    await waitFor(() => expect(result.current.syncState).toBe("synced"));
    expect(result.current.notice).toBeNull();

    let finishWrite: (() => void) | undefined;
    vi.mocked(client.writeCloudProgressBatch).mockImplementation(() => new Promise<void>((resolve) => {
      finishWrite = resolve;
    }));
    vi.mocked(client.writeCloudProgressBatch).mockClear();
    act(() => result.current.setStatus("FC001", "hanzi-meaning", "learning"));
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalled());
    expect(result.current.syncState).toBe("syncing");
    expect(result.current.notice).toBeNull();

    await act(async () => finishWrite?.());
    await waitFor(() => expect(result.current.syncState).toBe("synced"));
    expect(result.current.notice).toBeNull();
  });

  it("combines unseen units with Firebase learning progress without writing progress for unseen cards", async () => {
    const { client, publishProgress } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", {}));
    vi.mocked(client.writeCloudProgressBatch).mockClear();
    const learning: ProgressEntry = {
      ...progressEntry(), direction: "hanzi-meaning", resetAt: 0, schemaVersion: 2,
    };
    const known: ProgressEntry = {
      ...learning, cardId: "FC002", status: "known",
    };
    act(() => publishProgress({
      [unitKey(learning.cardId, learning.direction)]: learning,
      [unitKey(known.cardId, known.direction)]: known,
    }));
    await waitFor(() => expect(Object.keys(result.current.progress)).toHaveLength(2));
    const units = createStudyUnits(options.cards.filter((card) => ["FC001", "FC002"].includes(card.id)));
    const queue = visibleUnits(units, "study", result.current.progress,
      { query: "", topic: "all", type: "all" }, {}, new Set(["CP001"]), options.packIdByCardId, "en");
    expect(queue.map((unit) => unit.key)).toEqual(["FC001::hanzi-meaning", "FC001::meaning-hanzi"]);
    expect(result.current.progress["FC001::meaning-hanzi"]).toBeUndefined();
    expect(client.writeCloudProgressBatch).not.toHaveBeenCalled();
    act(() => result.current.setStatus("FC001", "meaning-hanzi", "learning"));
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", {
      "FC001::meaning-hanzi": expect.objectContaining({
        cardId: "FC001", direction: "meaning-hanzi", status: "learning", schemaVersion: 2, resetAt: 0,
      }),
    }));
  });

  it("performs Pack-State Migration and unions guest packs on sign-in", async () => {
    const progress = progressEntry();
    const favorite = favoriteEntry();
    localProgress.writeGuest({
      [unitKey(progress.cardId, progress.direction)]: progress,
    });
    localFavorites.writeGuest({ [favorite.cardId]: favorite });
    localCardPacks.writeGuest(packState(["CP001", "CP002"]));
    const { client } = firebaseAdapter();

    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(result.current.user?.uid).toBe("alice"));
    await waitFor(() =>
      expect(client.mergeCloudCardPackState).toHaveBeenCalled(),
    );
    expect(client.mergeCloudCardPackState).toHaveBeenCalledWith(
      "alice",
      expect.objectContaining({ openPackIds: ["CP001", "CP002"] }),
      options.orderedPackIds,
      options.packIdByCardId,
      expect.objectContaining({ openPackIds: ["CP001", "CP002"] }),
    );
    await waitFor(() =>
      expect(client.writeCloudProgressBatch).toHaveBeenCalled(),
    );
    expect(client.writeCloudProgressBatch).toHaveBeenCalledWith(
      "alice",
      {
        [unitKey(progress.cardId, "hanzi-meaning")]: expect.objectContaining({
          direction: "hanzi-meaning",
          resetAt: 0,
          schemaVersion: 2,
        }),
      },
    );
  });

  it("lets a tied neutral cloud record beat legacy local progress without re-uploading it", async () => {
    const legacy = { ...progressEntry(), serverUpdatedAt: 100 };
    localProgress.writeGuest({
      [unitKey(legacy.cardId, legacy.direction)]: legacy,
    });
    const { client, publishProgress } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalled());
    vi.mocked(client.writeCloudProgressBatch).mockClear();

    const cloud: ProgressEntry = {
      ...legacy,
      direction: "hanzi-meaning",
      status: "known",
      serverUpdatedAt: 11,
      resetAt: 0,
      schemaVersion: 2,
    };
    act(() =>
      publishProgress({
        [unitKey(cloud.cardId, cloud.direction)]: cloud,
      }),
    );

    await waitFor(() =>
      expect(result.current.progress[unitKey(cloud.cardId, cloud.direction)]).toEqual(cloud),
    );
    expect(client.writeCloudProgressBatch).not.toHaveBeenCalled();
    expect(
      localProgress.readUser("alice").value[unitKey(legacy.cardId, legacy.direction)],
    ).toEqual(legacy);
  });

  it("drops local and pending state when a newer Reset Boundary arrives", async () => {
    const progress = progressEntry();
    const favorite = favoriteEntry();
    localProgress.writeGuest({
      [unitKey(progress.cardId, progress.direction)]: progress,
    });
    localFavorites.writeGuest({ [favorite.cardId]: favorite });
    const { client, publishPackState } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(result.current.progress).not.toEqual({}));
    act(() => publishPackState(packState(["CP001"], 100, 100)));

    await waitFor(() => expect(result.current.progress).toEqual({}));
    expect(result.current.favorites).toEqual({});
    expect(localProgress.readOutbox("alice").value).toEqual({});
    expect(localFavorites.readOutbox("alice").value).toEqual({});
  });

  it("applies a server-confirmed Account Reset before clearing local study state", async () => {
    const progress = progressEntry();
    const favorite = favoriteEntry();
    localProgress.writeGuest({
      [unitKey(progress.cardId, progress.direction)]: progress,
    });
    localFavorites.writeGuest({ [favorite.cardId]: favorite });
    localCardPacks.writeGuest(packState(["CP001", "CP002"]));
    const resetState = packState(["CP001"], 100, 100);
    const { client } = firebaseAdapter({
      resetCloudStudyState: vi.fn(async () => resetState),
    });
    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(result.current.user?.uid).toBe("alice"));
    let reset = false;
    await act(async () => {
      reset = await result.current.resetStudy();
    });

    expect(reset).toBe(true);
    expect(client.resetCloudStudyState).toHaveBeenCalledWith("alice", "CP001");
    expect(result.current.progress).toEqual({});
    expect(result.current.favorites).toEqual({});
    expect(result.current.openPackIds).toEqual(["CP001"]);
    expect(localProgress.readUser("alice").value).toEqual({});
    expect(localFavorites.readUser("alice").value).toEqual({});
    expect(localCardPacks.readUser("alice").value).toEqual(resetState);
  });

  it("keeps local study state when a server-confirmed Account Reset fails", async () => {
    const progress = progressEntry();
    localProgress.writeGuest({
      [unitKey(progress.cardId, progress.direction)]: progress,
    });
    const { client } = firebaseAdapter({
      resetCloudStudyState: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(result.current.user?.uid).toBe("alice"));
    let reset = true;
    await act(async () => {
      reset = await result.current.resetStudy();
    });

    expect(reset).toBe(false);
    expect(result.current.progress).not.toEqual({});
    expect(result.current.notice).toBe("accountResetFailed");
  });

  it("retries a failed authenticated outbox without losing the pending change", async () => {
    const progress = progressEntry();
    localProgress.writeGuest({
      [unitKey(progress.cardId, progress.direction)]: progress,
    });
    const writeCloudProgressBatch = vi
      .fn<ProgressSyncFirebaseClient["writeCloudProgressBatch"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const { client } = firebaseAdapter({ writeCloudProgressBatch });
    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(result.current.syncState).toBe("error"));
    expect(result.current.notice).toBe("willSyncWhenOnline");
    expect(localProgress.readOutbox("alice").value).not.toEqual({});

    await act(async () => result.current.retry());

    await waitFor(() =>
      expect(writeCloudProgressBatch).toHaveBeenCalledTimes(2),
    );
    for (const [, uploaded] of writeCloudProgressBatch.mock.calls) {
      expect(Object.values(uploaded)).toEqual([
        expect.objectContaining({
          direction: "hanzi-meaning",
          resetAt: 0,
          schemaVersion: 2,
        }),
      ]);
    }
    expect(localProgress.readOutbox("alice").value).toEqual({});
    expect(result.current.notice).toBeNull();
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

it("uploads the latest progress and favorites queued during a delayed pack merge, retaining them on failure", async () => {
  const merge = deferred<CardPackState>();
  const { client } = firebaseAdapter({
    mergeCloudCardPackState: vi.fn(() => merge.promise),
    writeCloudProgressBatch: vi.fn(async () => { throw new Error("offline"); }),
    writeCloudFavoritesBatch: vi.fn(async () => { throw new Error("offline"); }),
  });
  const { result } = renderAuthenticatedSync(client);
  await waitFor(() => expect(client.mergeCloudCardPackState).toHaveBeenCalled());
  act(() => {
    result.current.setStatus("FC001", "hanzi-meaning", "learning");
    result.current.setStatus("FC001", "hanzi-meaning", "known");
    result.current.setFavorite("FC002", true);
  });
  await act(async () => merge.resolve(packState()));
  await waitFor(() => expect(result.current.syncState).toBe("error"));
  const progress = localProgress.readOutbox("alice").value;
  const favorites = localFavorites.readOutbox("alice").value;
  expect(progress["FC001::hanzi-meaning"].status).toBe("known");
  expect(favorites.FC002.favorite).toBe(true);
  expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", progress);
  expect(client.writeCloudFavoritesBatch).toHaveBeenCalledWith("alice", favorites);

  vi.mocked(client.writeCloudProgressBatch).mockResolvedValue(undefined);
  vi.mocked(client.writeCloudFavoritesBatch).mockResolvedValue(undefined);
  await act(async () => result.current.retry());
  expect(localProgress.readOutbox("alice").value).toEqual({});
  expect(localFavorites.readOutbox("alice").value).toEqual({});
});

it("keeps a newer decision queued while the preceding batch is being acknowledged", async () => {
  const { client } = firebaseAdapter();
  const { result } = renderAuthenticatedSync(client);
  await waitFor(() => expect(localCardPacks.readOutbox("alice").value).toBeNull());
  const write = deferred<undefined>();
  vi.mocked(client.writeCloudProgressBatch).mockClear().mockImplementationOnce(() => write.promise);
  act(() => result.current.setStatus("FC001", "hanzi-meaning", "learning"));
  await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalledTimes(1));
  act(() => result.current.setStatus("FC001", "hanzi-meaning", "known"));
  const latest = localProgress.readOutbox("alice").value;
  await act(async () => write.resolve(undefined));
  await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalledTimes(2));
  expect(client.writeCloudProgressBatch).toHaveBeenLastCalledWith("alice", latest);
  expect(latest["FC001::hanzi-meaning"].status).toBe("known");
  expect(localProgress.readOutbox("alice").value).toEqual({});
});

it("preserves pending pack openings across sign-out and uploads them on the next sign-in", async () => {
  const { client } = firebaseAdapter({
    mergeCloudCardPackState: vi.fn(async () => { throw new Error("offline"); }),
  });
  const { result, unmount } = renderAuthenticatedSync(client);
  await waitFor(() => expect(result.current.syncState).toBe("error"));
  act(() => result.current.openPack("CP002"));
  await waitFor(() => expect(result.current.syncState).toBe("error"));
  await act(async () => result.current.signOut());
  expect(result.current.openPackIds).toEqual(["CP001"]);
  expect(localCardPacks.readOutbox("alice").value?.openPackIds).toContain("CP002");
  unmount();

  const reconnected = firebaseAdapter();
  const next = renderAuthenticatedSync(reconnected.client);
  await waitFor(() => expect(reconnected.client.mergeCloudCardPackState).toHaveBeenCalled());
  expect(next.result.current.openPackIds).toContain("CP002");
  await waitFor(() => expect(localCardPacks.readOutbox("alice").value).toBeNull());
});

it("keeps post-reset decisions made while a pack transaction is still pending", async () => {
  const merge = deferred<CardPackState>();
  const { client, publishPackState } = firebaseAdapter({
    mergeCloudCardPackState: vi.fn(() => merge.promise),
  });
  const { result } = renderAuthenticatedSync(client);
  await waitFor(() => expect(client.mergeCloudCardPackState).toHaveBeenCalled());
  const resetAt = Date.now() + 1000;
  act(() => {
    result.current.setStatus("FC001", "hanzi-meaning", "known");
    publishPackState(packState(["CP001"], resetAt, resetAt));
    result.current.setStatus("FC002", "hanzi-meaning", "learning");
  });
  await act(async () => merge.resolve(packState(["CP001"], resetAt, resetAt)));
  expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", {
    "FC002::hanzi-meaning": expect.objectContaining({ resetAt, status: "learning" }),
  });
  expect(result.current.progress["FC001::hanzi-meaning"]).toBeUndefined();
});

describe("joining an account that was reset before", () => {
  const FIRST = "FC001::hanzi-meaning";
  const SECOND = "FC002::hanzi-meaning";
  const studied = (cardId: string, clientUpdatedAt: number, resetAt = 0): ProgressEntry => ({
    ...progressEntry(), cardId, direction: "hanzi-meaning", clientUpdatedAt, resetAt, schemaVersion: 2,
  });

  function resetAccount() {
    const adapter = firebaseAdapter({
      mergeCloudCardPackState: vi.fn(async () => packState(["CP001"], 100, 100)),
    });
    return { ...adapter, ...renderAuthenticatedSync(adapter.client) };
  }

  it("keeps and sends what a guest studied after the reset, and drops what is older", async () => {
    localProgress.writeGuest({ [FIRST]: studied("FC001", 200), [SECOND]: studied("FC002", 50) });
    localFavorites.writeGuest({
      FC001: { ...favoriteEntry(), cardId: "FC001", clientUpdatedAt: 50 },
      FC002: { ...favoriteEntry(), clientUpdatedAt: 200 },
    });
    const { client, result, publishPackState, publishProgress, publishFavorites } = resetAccount();
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalled());
    act(() => {
      publishPackState(packState(["CP001"], 100, 100));
      publishProgress({ [FIRST]: studied("FC001", 200, 100) });
      publishFavorites({ FC002: { ...favoriteEntry(), clientUpdatedAt: 200, resetAt: 100, schemaVersion: 2 } });
    });
    await waitFor(() => expect(result.current.syncState).toBe("synced"));

    expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", { [FIRST]: studied("FC001", 200, 100) });
    expect(client.writeCloudFavoritesBatch).toHaveBeenCalledWith("alice", {
      FC002: expect.objectContaining({ clientUpdatedAt: 200, resetAt: 100 }),
    });
    expect(Object.keys(result.current.progress)).toEqual([FIRST]);
    expect(Object.keys(result.current.favorites)).toEqual(["FC002"]);
    expect(localProgress.readUser("alice").value).toEqual(result.current.progress);
  });

  // The rules refuse a batch with an entry older than the account's, so sending it would stop the sync.
  it("lets the account's newer answers win even when they arrive before its reset is known", async () => {
    const merge = deferred<CardPackState>();
    localProgress.writeGuest({ [FIRST]: studied("FC001", 200) });
    const { client, publishProgress } = firebaseAdapter({ mergeCloudCardPackState: vi.fn(() => merge.promise) });
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.mergeCloudCardPackState).toHaveBeenCalled());
    const cloud = { [FIRST]: studied("FC001", 300, 100), [SECOND]: studied("FC002", 300, 100) };
    act(() => publishProgress(cloud));
    await act(async () => merge.resolve(packState(["CP001"], 100, 100)));

    expect(result.current.progress).toEqual(cloud);
    expect(localProgress.readOutbox("alice").value).toEqual({});
    expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", {});
  });
});

describe("signing in to keep only what the account has", () => {
  const GUESTS = "FC001::hanzi-meaning";
  const ACCOUNTS = "FC002::hanzi-meaning";
  const DAY = "2026-12-20_guestbrowser";
  const studied = (cardId: string): ProgressEntry => ({
    ...progressEntry(), cardId, direction: "hanzi-meaning", resetAt: 0, schemaVersion: 2,
  });

  beforeEach(async () => {
    localProgress.writeGuest({ [GUESTS]: studied("FC001") });
    localCardPacks.writeGuest(packState(["CP001", "CP002"]));
    localStudyDays.writeGuest({
      [DAY]: {
        day: "2026-12-20", source: "guestbrowser", answered: 1, missed: 0, recalled: 1, mastered: 1, learning: 0,
        clientUpdatedAt: 10, serverUpdatedAt: null, resetAt: 0, schemaVersion: 2,
      },
    });
    await signInWithGuest("discard", async () => undefined);
  });

  it("deletes the guest's study once the account has shown its own, and never sends it", async () => {
    const { client, publishPackState, publishFavorites, publishProgress } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalled());
    // Answered before the account has said anything.
    act(() => result.current.setStatus("FC003", "hanzi-meaning", "known"));
    act(() => {
      publishPackState(packState());
      publishFavorites({});
    });
    await waitFor(() => expect(localProgress.readOutbox("alice").value).toEqual({}));
    expect(result.current.syncState).toBe("syncing");
    expect(localProgress.readGuest().value).toHaveProperty([GUESTS]);

    act(() => publishProgress({ [ACCOUNTS]: studied("FC002") }));
    await waitFor(() => expect(result.current.syncState).toBe("synced"));
    expect(Object.keys(result.current.progress).sort()).toEqual([ACCOUNTS, "FC003::hanzi-meaning"]);
    expect(result.current.openPackIds).toEqual(["CP001"]);
    expect(result.current.studyDays).not.toHaveProperty(DAY);
    expect(JSON.stringify(vi.mocked(client.writeCloudProgressBatch).mock.calls)).not.toContain("FC001");
    expect(localProgress.readGuest().value).toEqual({});
    expect(localStudyDays.readGuest().value).toEqual({});
    expect(guestDiscardedAt()).toBeNull();
  });

  it("keeps the guest's study when the account turns out to have none", async () => {
    const { client, publishPackState, publishFavorites, publishProgress } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalled());
    expect(result.current.progress).toEqual({});
    act(() => {
      publishPackState(packState());
      publishFavorites({});
      publishProgress({});
    });
    await waitFor(() => expect(result.current.syncState).toBe("synced"));
    expect(client.writeCloudProgressBatch).toHaveBeenCalledWith("alice", { [GUESTS]: studied("FC001") });
    expect(Object.keys(result.current.progress)).toEqual([GUESTS]);
    expect(result.current.openPackIds).toEqual(["CP001", "CP002"]);
    expect(result.current.studyDays).toHaveProperty([DAY]);
    expect(localStudyDays.readOutbox("alice").value).toHaveProperty([DAY]);
    expect(localProgress.readGuest().value).toEqual({});
    expect(guestDiscardedAt()).toBeNull();
  });

  it("remembers the choice until the next visit when the account could not be read", async () => {
    const first = renderAuthenticatedSync(firebaseAdapter().client);
    await waitFor(() => expect(first.result.current.user?.uid).toBe("alice"));
    first.unmount();
    const { client, publishPackState, publishFavorites, publishProgress } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.writeCloudProgressBatch).toHaveBeenCalled());
    act(() => {
      publishPackState(packState());
      publishFavorites({});
      publishProgress({ [ACCOUNTS]: studied("FC002") });
    });
    await waitFor(() => expect(result.current.syncState).toBe("synced"));
    expect(Object.keys(result.current.progress)).toEqual([ACCOUNTS]);
  });

  it("forgets the choice when signing in fails, or joins the next time", async () => {
    await expect(signInWithGuest("discard", () => Promise.reject(new Error("closed")))).rejects.toThrow("closed");
    expect(guestDiscardedAt()).toBeNull();
    await signInWithGuest("discard", async () => undefined);
    expect(guestDiscardedAt()).not.toBeNull();
    await signInWithGuest("join", async () => undefined);
    expect(guestDiscardedAt()).toBeNull();
  });
});

it("starts over completely on the device that resets, even when its clock is ahead of the server's", async () => {
  const reset = deferred<CardPackState>();
  const { client, publishPackState } = firebaseAdapter({ resetCloudStudyState: vi.fn(() => reset.promise) });
  const { result } = renderAuthenticatedSync(client);
  await waitFor(() => expect(client.writeCloudFavoritesBatch).toHaveBeenCalled());
  act(() => result.current.setStatus("FC001", "hanzi-meaning", "known"));
  vi.mocked(client.writeCloudProgressBatch).mockClear();

  const next = packState(["CP001"], 100, 100);
  let done: Promise<boolean>;
  act(() => { done = result.current.resetStudy(); });
  act(() => publishPackState(next));
  expect(result.current.progress).toEqual({});
  expect(localProgress.readOutbox("alice").value).toEqual({});
  await act(async () => {
    reset.resolve(next);
    await done;
  });
  expect(result.current.progress).toEqual({});
  for (const [, sent] of vi.mocked(client.writeCloudProgressBatch).mock.calls) expect(sent).toEqual({});
});

describe("initial session readiness", () => {
  const SIGNED_IN_HINT_KEY = "yuwenke:signed-in:v1";

  function pendingAuth() {
    let resolveAuth: Parameters<ProgressSyncFirebaseClient["observeAuth"]>[0] = () => undefined;
    const { client } = firebaseAdapter({
      observeAuth: vi.fn((onUser) => {
        resolveAuth = onUser;
        return () => undefined;
      }),
    });
    return { client, resolveAuth: (next: Parameters<typeof resolveAuth>[0]) => resolveAuth(next) };
  }

  it("keeps the loading state until Firebase resolves who signed in on a device that was signed in", async () => {
    window.localStorage.setItem(SIGNED_IN_HINT_KEY, "1");
    const { client, resolveAuth } = pendingAuth();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.observeAuth).toHaveBeenCalled());
    expect(result.current.ready).toBe(false);

    act(() => resolveAuth(user));

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.user).toEqual(user);
  });

  it("starts a guest session without waiting for Firebase on a device that was never signed in", async () => {
    window.localStorage.removeItem(SIGNED_IN_HINT_KEY);
    const { client } = pendingAuth();
    const { result } = renderAuthenticatedSync(client);

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.user).toBeNull();
    expect(result.current.syncState).toBe("local");
  });

  it("hands a guest session over to a sign-in Firebase reports later and remembers the device", async () => {
    window.localStorage.removeItem(SIGNED_IN_HINT_KEY);
    const { client, resolveAuth } = pendingAuth();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(client.observeAuth).toHaveBeenCalled());

    act(() => resolveAuth(user));

    await waitFor(() => expect(result.current.user).toEqual(user));
    expect(window.localStorage.getItem(SIGNED_IN_HINT_KEY)).toBe("1");
  });

  it("forgets the signed-in device on sign-out", async () => {
    const { client } = firebaseAdapter();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(result.current.user).toEqual(user));
    expect(window.localStorage.getItem(SIGNED_IN_HINT_KEY)).toBe("1");

    await act(async () => result.current.signOut());

    expect(window.localStorage.getItem(SIGNED_IN_HINT_KEY)).toBeNull();
  });

  it("lets a previously signed-in device start as a guest as soon as Firebase resolves null auth", async () => {
    window.localStorage.setItem(SIGNED_IN_HINT_KEY, "1");
    const { client, resolveAuth } = pendingAuth();
    const { result } = renderAuthenticatedSync(client);
    await waitFor(() => expect(client.observeAuth).toHaveBeenCalled());
    expect(result.current.ready).toBe(false);

    act(() => resolveAuth(null));

    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.user).toBeNull();
    expect(result.current.syncState).toBe("local");
    expect(window.localStorage.getItem(SIGNED_IN_HINT_KEY)).toBeNull();
  });

  it("proceeds as a guest and reports the failure when the Firebase bundle cannot load", async () => {
    window.localStorage.setItem(SIGNED_IN_HINT_KEY, "1");
    const { result } = renderHook(() =>
      useProgressSync(options, {
        firebaseConfigured: true,
        loadFirebaseClient: async () => {
          throw new Error("bundle unavailable");
        },
      }),
    );

    await waitFor(() => expect(result.current.notice).toBe("syncPrepareFailed"));
    expect(result.current.syncState).toBe("error");
    expect(result.current.ready).toBe(true);
    expect(result.current.user).toBeNull();
  });
});

describe("a guest with two tabs open", () => {
  const renderGuest = () => renderHook(() => useProgressSync(options, {
    firebaseConfigured: false, loadFirebaseClient: async () => firebaseAdapter().client,
  }));

  it("keeps what each tab studied", () => {
    const [first, second] = [renderGuest(), renderGuest()];
    act(() => first.result.current.setStatus("FC001", "hanzi-meaning", "known", "recalled"));
    act(() => first.result.current.openPack("CP002"));
    act(() => second.result.current.setStatus("FC002", "hanzi-meaning", "learning", "missed"));
    act(() => second.result.current.setFavorite("FC002", true));

    expect(Object.keys(localProgress.readGuest().value)).toEqual(["FC001::hanzi-meaning", "FC002::hanzi-meaning"]);
    expect(localCardPacks.readGuest().value?.openPackIds).toEqual(["CP001", "CP002"]);
    expect(Object.keys(localFavorites.readGuest().value)).toEqual(["FC002"]);
    expect(Object.values(localStudyDays.readGuest().value).find(({ answered }) => answered > 0)?.answered).toBe(2);
  });

  it("shows in one tab what the other studied, and starts over in both", () => {
    const [first, second] = [renderGuest(), renderGuest()];
    const changedElsewhere = () => act(() => void window.dispatchEvent(new Event("storage")));
    act(() => first.result.current.setStatus("FC001", "hanzi-meaning", "known", "recalled"));
    changedElsewhere();
    expect(second.result.current.progress["FC001::hanzi-meaning"]?.status).toBe("known");

    act(() => void first.result.current.resetStudy());
    changedElsewhere();
    expect(second.result.current.progress).toEqual({});
    expect(second.result.current.studyDays).toEqual({});
    act(() => second.result.current.setStatus("FC002", "hanzi-meaning", "known", "recalled"));
    expect(Object.keys(localProgress.readGuest().value)).toEqual(["FC002::hanzi-meaning"]);
  });
});

it("sends an account's answers, favorites and packs when the browser has no room to save them", async () => {
  const { client, publishProgress, publishPackState, publishFavorites } = firebaseAdapter();
  const { result } = renderAuthenticatedSync(client);
  await waitFor(() => expect(client.observeCloudCardPackState).toHaveBeenCalled());
  act(() => {
    publishPackState(packState());
    publishProgress({});
    publishFavorites({});
  });
  await waitFor(() => expect(result.current.syncState).toBe("synced"));

  const full = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
    throw new DOMException("Storage full", "QuotaExceededError");
  });
  try {
    act(() => {
      result.current.setStatus("FC001", "hanzi-meaning", "known", "recalled");
      result.current.setFavorite("FC002", true);
      result.current.openPack("CP002");
    });
    await waitFor(() => expect(result.current.syncState).toBe("synced"));
    const sentTo = (write: ProgressSyncFirebaseClient["writeCloudProgressBatch" | "writeCloudFavoritesBatch"]) =>
      vi.mocked(write).mock.calls.flatMap(([, entries]) => Object.keys(entries));
    expect(sentTo(client.writeCloudProgressBatch)).toEqual(["FC001::hanzi-meaning"]);
    expect(sentTo(client.writeCloudFavoritesBatch)).toEqual(["FC002"]);
    expect(vi.mocked(client.mergeCloudCardPackState).mock.lastCall?.[1].openPackIds).toEqual(["CP001", "CP002"]);
    expect(result.current.storageAvailable).toBe(false);
  } finally {
    full.mockRestore();
    act(() => void result.current.signOut());
  }
});

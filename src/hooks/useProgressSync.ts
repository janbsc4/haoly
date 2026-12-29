import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";

import type {
  FavoriteMap,
  Flashcard,
  NeutralDirection,
  PackIdByCardId,
  ProgressMap,
  ProgressStatus,
  RecallOutcome,
  StudyDayMap,
} from "../types";
import { isFirebaseConfigured } from "../lib/firebaseConfig";
import {
  loadFirebaseClient as loadDefaultFirebaseClient,
  type ProgressSyncFirebaseClient,
} from "../lib/firebaseLoader";
import type { NoticeKey } from "../lib/messages";
import { clearConversations } from "../lib/conversationStorage";
import { forgetGuestDiscarded, guestDiscardedAt, signInWithGuest, type GuestStudy } from "../lib/guestStudy";
import {
  entriesSent,
  freshLearner,
  hasStudied,
  hasUnsent,
  joinAccount,
  NO_GUEST,
  openGuest,
  openPack as openPackIn,
  packsSent,
  prepareToSend,
  receiveFavorites,
  receivePacks,
  receiveProgress,
  recordAnswer,
  resetLearner,
  starCard,
  type LearnerState,
  type SavedLearner,
} from "../lib/learnerState";
import { localLearnerState } from "../lib/localLearnerState";
import { localStudyDays } from "../lib/localStudyDays";
import { nextClientTimestamp } from "../lib/study";
import { useStudyDays } from "./useStudyDays";

export type { ProgressSyncFirebaseClient };

export interface ProgressSyncDependencies {
  firebaseConfigured: boolean;
  loadFirebaseClient: () => Promise<ProgressSyncFirebaseClient>;
}

// Remembers whether this device ended its last visit signed in. Only then
// does the first card wait for Firebase auth; everyone else starts as a guest
// at once, and a sign-in Firebase still reports later takes over the session.
const SIGNED_IN_HINT_KEY = "yuwenke:signed-in:v1";

function wasSignedIn(): boolean {
  try {
    return window.localStorage.getItem(SIGNED_IN_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberSignedIn(signedIn: boolean): void {
  try {
    if (signedIn) window.localStorage.setItem(SIGNED_IN_HINT_KEY, "1");
    else window.localStorage.removeItem(SIGNED_IN_HINT_KEY);
  } catch {
    // Without the hint the next visit starts as a guest until auth resolves.
  }
}

export type SyncState =
  | "local"
  | "syncing"
  | "synced"
  | "offline"
  | "error";

interface UseProgressSyncResult {
  progress: ProgressMap;
  studyDays: StudyDayMap;
  favorites: FavoriteMap;
  openPackIds: string[];
  ready: boolean;
  storageAvailable: boolean;
  user: User | null;
  syncState: SyncState;
  firebaseConfigured: boolean;
  firebaseReady: boolean;
  notice: NoticeKey | null;
  resetting: boolean;
  setStatus: (
    cardId: string,
    direction: NeutralDirection,
    status: ProgressStatus,
    outcome?: RecallOutcome,
  ) => void;
  setFavorite: (cardId: string, favorite: boolean) => void;
  openPack: (packId: string) => void;
  resetStudy: () => Promise<boolean>;
  signIn: (guest: GuestStudy) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<DeleteAccountResult>;
  retry: () => Promise<void>;
  clearNotice: () => void;
}

/**
 * "needs-recent-sign-in" means nothing was touched: the learner must sign in
 * again first, so deleting the Firebase user can't fail after the data is gone.
 */
export type DeleteAccountResult =
  | "deleted"
  | "needs-recent-sign-in"
  | "failed"
  // The study data is gone but the Firebase user remains; deleting again finishes the job.
  | "incomplete";

// Firebase refuses to delete a user whose sign-in is older than about five
// minutes, so ask for a fresh one a little earlier.
const RECENT_SIGN_IN_MS = 4 * 60 * 1000;

interface UseProgressSyncOptions {
  cards: Flashcard[];
  orderedPackIds: string[];
  packIdByCardId: PackIdByCardId;
  /**
   * Runs before any study data is deleted, with a fresh ID token, for work
   * that needs the account to still exist (such as removing reminder
   * subscriptions). If it throws, nothing is deleted.
   */
  beforeAccountDeleted?: (idToken: string) => Promise<void>;
}

type StudyKind = "progress" | "favorites" | "cardPacks";

const NOTHING = {};

const defaultDependencies: ProgressSyncDependencies = {
  firebaseConfigured: isFirebaseConfigured,
  loadFirebaseClient: loadDefaultFirebaseClient,
};

/**
 * Upper bound for the first Firebase auth resolution before a device that was
 * signed in may start as a guest. Firebase resolves auth from local
 * persistence without network access, so this only trips on wedged loads.
 */
const AUTH_RESOLUTION_WATCHDOG_MS = 5000;

const SILENT_SIGN_IN_CODES = new Set([
  "auth/popup-closed-by-user",
  "auth/cancelled-popup-request",
]);

function syncFailure(): SyncState {
  return typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error";
}

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : "";
}

export function useProgressSync(
  {
    cards,
    orderedPackIds,
    packIdByCardId,
    beforeAccountDeleted,
  }: UseProgressSyncOptions,
  {
    firebaseConfigured,
    loadFirebaseClient,
  }: ProgressSyncDependencies = defaultDependencies,
): UseProgressSyncResult {
  const [learner, setLearner] = useState<LearnerState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [authResolved, setAuthResolved] = useState(
    () => !firebaseConfigured || !wasSignedIn(),
  );
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [syncState, setSyncState] = useState<SyncState>("local");
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [notice, setNotice] = useState<NoticeKey | null>(null);
  const [resetting, setResetting] = useState(false);

  // The latest state, for callbacks that outlive the render they were made in.
  const learnerRef = useRef<LearnerState | null>(null);
  const firebaseClientRef = useRef<ProgressSyncFirebaseClient | null>(null);
  const userRef = useRef<User | null>(null);
  const generationRef = useRef(0);
  const beforeAccountDeletedRef = useRef(beforeAccountDeleted);
  // Bumped to run the auth and cloud subscriptions again after a failed deletion stopped them.
  const [syncRestarts, setSyncRestarts] = useState(0);
  const unsubscribeCloudRef = useRef<Array<() => void>>([]);
  const flushingRef = useRef(false);
  const guestPackMergeRef = useRef({ active: false, openPackIds: [] as string[] });
  const confirmedRef = useRef({ progress: false, favorites: false, cardPacks: false });
  // What the server itself has told of the account since signing in.
  const heardRef = useRef(new Set<StudyKind>());
  // Set while this device resets the account: nothing studied on it may stay,
  // not even answers that a fast clock dates after the reset.
  const startingOverRef = useRef(false);
  // Reads the latest cloud progress and favorites again. They can arrive before
  // the Reset Boundary they belong to, and are ignored until it is known.
  const replayCloudRef = useRef<() => void>(() => undefined);

  const catalog = useMemo(
    () => ({ cards, orderedPackIds, packIdByCardId }),
    [cards, orderedPackIds, packIdByCardId],
  );

  // The Firebase client loader is part of the hook's injectable dependencies
  // and is not guaranteed to be referentially stable across renders, so the
  // async flows read it through a ref instead of capturing it in closures.
  const loadFirebaseClientRef = useRef(loadFirebaseClient);
  useEffect(() => {
    loadFirebaseClientRef.current = loadFirebaseClient;
    beforeAccountDeletedRef.current = beforeAccountDeleted;
  }, [loadFirebaseClient, beforeAccountDeleted]);

  const { studyDays, recordStudyDay, forgetStudyDays, stopStudyDaysSync } = useStudyDays({
    cards,
    uid: user?.uid ?? null,
    resetAt: learner?.packs.resetAt ?? null,
    synced: syncState === "synced",
    restarts: syncRestarts,
    loadFirebaseClient,
  });

  const show = useCallback((next: LearnerState) => {
    learnerRef.current = next;
    // What is left to send is not on screen.
    setLearner((shown) =>
      shown?.progress.entries === next.progress.entries &&
      shown.favorites.entries === next.favorites.entries &&
      shown.packs === next.packs
        ? shown
        : next);
  }, []);

  /** Takes the learner one step further, on screen and in this browser's storage. */
  const change = useCallback(
    (step: (state: LearnerState) => LearnerState) => {
      const current = learnerRef.current;
      if (!current) return;
      const uid = userRef.current?.uid;
      if (!uid) {
        // From what is saved, because another tab may have added to it.
        const before = openGuest(localLearnerState.readGuest(), catalog);
        const next = step(before);
        show(next);
        if (!localLearnerState.writeGuest(next, before)) setStorageAvailable(false);
        return;
      }
      const before = localLearnerState.withUnsent(uid, current);
      const next = step(before);
      show(next);
      if (!localLearnerState.writeAccount(uid, next, before)) setStorageAvailable(false);
      if (next.packs.resetAt > before.packs.resetAt) replayCloudRef.current();
    },
    [catalog, show],
  );

  const showGuest = useCallback(() => {
    const saved = localLearnerState.readGuest();
    const guest = openGuest(saved, catalog);
    show(guest);
    // Packs inferred from earlier study are kept from now on.
    if (!saved.packs) localLearnerState.writeGuestPacks(guest.packs);
    setStorageAvailable(saved.available);
  }, [catalog, show]);

  // What a guest does in another tab shows here too. An account hears of it from the cloud.
  useEffect(() => {
    const showOtherTab = () => {
      if (!userRef.current && learnerRef.current) show(openGuest(localLearnerState.readGuest(), catalog));
    };
    window.addEventListener("storage", showOtherTab);
    return () => window.removeEventListener("storage", showOtherTab);
  }, [catalog, show]);

  const stillUnsent = useCallback(
    (uid: string) => learnerRef.current !== null &&
      hasUnsent(localLearnerState.withUnsent(uid, learnerRef.current)),
    [],
  );

  // flushOutboxes re-enqueues itself after a successful flush while entries
  // remain pending. The self call goes through a ref because a callback
  // cannot memoize a reference to itself.
  const flushOutboxesRef = useRef<(uid: string, generation: number) => Promise<void>>(
    async () => {},
  );

  const join = useCallback((uid: string, guest: SavedLearner) => {
    const { state, guestPackIds } = joinAccount(guest, localLearnerState.readAccount(uid), catalog);
    guestPackMergeRef.current = { active: true, openPackIds: guestPackIds };
    show(state);
    localLearnerState.writeAccount(uid, state);
    setSyncState("syncing");
  }, [catalog, show]);

  const settleSyncState = useCallback((uid: string) => {
    const { progress, favorites, cardPacks } = confirmedRef.current;
    const discardedAt = guestDiscardedAt();
    if (
      !progress || !favorites || !cardPacks || stillUnsent(uid) ||
      (discardedAt !== null && heardRef.current.size < 3)
    ) {
      setSyncState("syncing");
      return;
    }
    if (discardedAt !== null) {
      if (learnerRef.current && !hasStudied(learnerRef.current, discardedAt)) {
        // The account had nothing to keep instead.
        forgetGuestDiscarded();
        join(uid, localLearnerState.readGuest());
        void flushOutboxesRef.current(uid, generationRef.current);
        return;
      }
      localStudyDays.clearGuest();
    }
    localLearnerState.clearGuest();
    setSyncState("synced");
  }, [join, stillUnsent]);

  const unsubscribeCloud = useCallback(() => {
    for (const unsubscribe of unsubscribeCloudRef.current) unsubscribe();
    unsubscribeCloudRef.current = [];
  }, []);

  const flushOutboxes = useCallback(
    async (uid: string, generation: number) => {
      if (flushingRef.current || generation !== generationRef.current) return;
      if (!stillUnsent(uid)) {
        settleSyncState(uid);
        return;
      }

      flushingRef.current = true;
      setSyncState("syncing");
      let succeeded = false;
      try {
        const firebase = await loadFirebaseClientRef.current();
        if (generation !== generationRef.current || userRef.current?.uid !== uid) return;
        firebaseClientRef.current = firebase;
        const pendingCardPacks = learnerRef.current &&
          localLearnerState.withUnsent(uid, learnerRef.current).unsentPacks;
        if (pendingCardPacks) {
          const merged = await firebase.mergeCloudCardPackState(
            uid,
            pendingCardPacks,
            orderedPackIds,
            packIdByCardId,
            guestPackMergeRef.current,
          );
          if (generation !== generationRef.current || userRef.current?.uid !== uid) return;
          guestPackMergeRef.current.active = false;
          change((state) => packsSent(state, pendingCardPacks, merged, startingOverRef.current));
          confirmedRef.current.cardPacks = true;
        }
        // Pack transactions can wait on the network. What is unsent is read
        // afterward so changes queued during that wait are included.
        change((state) => prepareToSend(state, catalog));
        const sent = {
          progress: learnerRef.current?.progress.unsent ?? {},
          favorites: learnerRef.current?.favorites.unsent ?? {},
        };
        await Promise.all([
          firebase.writeCloudProgressBatch(uid, sent.progress),
          firebase.writeCloudFavoritesBatch(uid, sent.favorites),
        ]);
        if (generation !== generationRef.current || userRef.current?.uid !== uid) return;

        change((state) => entriesSent(state, sent));
        if (Object.keys(sent.progress).length > 0) confirmedRef.current.progress = true;
        if (Object.keys(sent.favorites).length > 0) confirmedRef.current.favorites = true;
        settleSyncState(uid);
        setNotice((current) => current === "willSyncWhenOnline" ? null : current);
        succeeded = true;
      } catch {
        if (generation === generationRef.current) {
          setSyncState(syncFailure());
          setNotice("willSyncWhenOnline");
        }
      } finally {
        flushingRef.current = false;
        const currentUser = userRef.current;
        if (
          currentUser && (succeeded || generation !== generationRef.current) &&
          stillUnsent(currentUser.uid)
        ) {
          void flushOutboxesRef.current(currentUser.uid, generationRef.current);
        }
      }
    },
    [catalog, change, orderedPackIds, packIdByCardId, settleSyncState, stillUnsent],
  );

  useEffect(() => {
    flushOutboxesRef.current = flushOutboxes;
  }, [flushOutboxes]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration of
       localStorage state into React; reading storage during render would be a
       side effect and break strict-mode double invocation. */
    showGuest();
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */

    if (!firebaseConfigured) return undefined;

    let cancelled = false;
    let unsubscribeAuth: () => void = () => undefined;
    // A wedged Firebase bundle (rare partial cache miss during the dynamic
    // import) must never trap the learner on the loading shell forever. After
    // a grace period the app proceeds as a guest, and a late auth resolution
    // takes over through the normal account-switch flows.
    const authWatchdog = window.setTimeout(() => {
      if (!cancelled) setAuthResolved(true);
    }, AUTH_RESOLUTION_WATCHDOG_MS);
    void loadFirebaseClientRef.current()
      .then((firebase) => {
        if (cancelled) return;
        firebaseClientRef.current = firebase;
        setFirebaseReady(true);
        unsubscribeAuth = firebase.observeAuth(
          (nextUser) => {
            const generation = generationRef.current + 1;
            generationRef.current = generation;
            confirmedRef.current = { progress: false, favorites: false, cardPacks: false };
            heardRef.current.clear();
            guestPackMergeRef.current.active = false;
            unsubscribeCloud();
            userRef.current = nextUser;
            setUser(nextUser);
            rememberSignedIn(nextUser !== null);
            // The first callback — user or null — is the app's authoritative
            // signal that guest/account state can be trusted for the first
            // queue build.
            setAuthResolved(true);

            if (!nextUser) {
              showGuest();
              setSyncState("local");
              return;
            }

            const { uid } = nextUser;
            join(uid, guestDiscardedAt() === null ? localLearnerState.readGuest() : NO_GUEST);

            const isCurrent = () =>
              generation === generationRef.current && userRef.current?.uid === uid;
            const listenerFailed = () => {
              if (generation === generationRef.current) setSyncState(syncFailure());
            };
            /** The server has said what it holds of one kind; `unsent` is what it lacks. */
            const confirm = (kind: StudyKind, unsent: object | null | undefined) => {
              confirmedRef.current[kind] = true;
              heardRef.current.add(kind);
              if (unsent && Object.keys(unsent).length > 0) void flushOutboxes(uid, generation);
              else settleSyncState(uid);
            };

            const replays: { progress?: () => void; favorites?: () => void } = {};
            replayCloudRef.current = () => {
              replays.progress?.();
              replays.favorites?.();
            };
            const onProgress: Parameters<typeof firebase.observeCloudProgress>[1] =
              (cloud, serverConfirmed, pendingWrites) => {
                replays.progress = () => onProgress(cloud, serverConfirmed, pendingWrites);
                if (!isCurrent()) return;
                const acknowledged = serverConfirmed && !pendingWrites;
                change((state) => receiveProgress(state, cloud, acknowledged, catalog));
                if (acknowledged) confirm("progress", learnerRef.current?.progress.unsent);
              };
            const onFavorites: Parameters<typeof firebase.observeCloudFavorites>[1] =
              (cloud, serverConfirmed, pendingWrites) => {
                replays.favorites = () => onFavorites(cloud, serverConfirmed, pendingWrites);
                if (!isCurrent()) return;
                const acknowledged = serverConfirmed && !pendingWrites;
                change((state) => receiveFavorites(state, cloud, acknowledged));
                if (acknowledged) confirm("favorites", learnerRef.current?.favorites.unsent);
              };
            unsubscribeCloudRef.current = [
              firebase.observeCloudProgress(uid, onProgress, listenerFailed),
              firebase.observeCloudFavorites(uid, onFavorites, listenerFailed),
              firebase.observeCloudCardPackState(
                uid,
                (cloud, serverConfirmed, pendingWrites) => {
                  if (!isCurrent()) return;
                  const acknowledged = serverConfirmed && !pendingWrites;
                  change((state) => receivePacks(state, cloud, acknowledged, startingOverRef.current));
                  if (acknowledged) confirm("cardPacks", learnerRef.current?.unsentPacks);
                },
                () => {
                  if (generation === generationRef.current) setSyncState("error");
                },
              ),
            ];

            void flushOutboxes(uid, generation);
          },
          () => {
            setAuthResolved(true);
            setSyncState("error");
            setNotice("syncStartFailed");
          },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setAuthResolved(true);
          setSyncState("error");
          setNotice("syncPrepareFailed");
        }
      });

    const handleOnline = () => {
      const currentUser = userRef.current;
      if (currentUser) {
        void flushOutboxes(currentUser.uid, generationRef.current);
      }
    };
    window.addEventListener("online", handleOnline);

    return () => {
      cancelled = true;
      window.clearTimeout(authWatchdog);
      generationRef.current += 1;
      unsubscribeCloud();
      unsubscribeAuth();
      window.removeEventListener("online", handleOnline);
    };
  }, [
    catalog,
    change,
    flushOutboxes,
    join,
    settleSyncState,
    showGuest,
    unsubscribeCloud,
    firebaseConfigured,
    syncRestarts,
  ]);

  /** Something the learner did, which an account has to hear about. */
  const study = useCallback(
    (kind: StudyKind, step: (state: LearnerState) => LearnerState) => {
      change(step);
      const currentUser = userRef.current;
      if (!currentUser) return;
      confirmedRef.current[kind] = false;
      setSyncState("syncing");
      void flushOutboxes(currentUser.uid, generationRef.current);
    },
    [change, flushOutboxes],
  );

  const setStatus = useCallback(
    (
      cardId: string,
      direction: NeutralDirection,
      status: ProgressStatus,
      outcome?: RecallOutcome,
    ) => {
      const before = learnerRef.current?.progress.entries ?? {};
      study("progress", (state) => recordAnswer(state, { cardId, direction, status, outcome }));
      recordStudyDay(before, learnerRef.current?.progress.entries ?? {}, outcome);
    },
    [recordStudyDay, study],
  );

  const setFavorite = useCallback(
    (cardId: string, favorite: boolean) =>
      study("favorites", (state) => starCard(state, cardId, favorite)),
    [study],
  );

  const openPack = useCallback(
    (packId: string) => {
      if (!orderedPackIds.includes(packId)) return;
      if (learnerRef.current?.packs.openPackIds.includes(packId)) return;
      study("cardPacks", (state) => openPackIn(state, packId));
    },
    [orderedPackIds, study],
  );

  /** A guest with nothing studied, in place of whoever was here. */
  const startFreshGuest = useCallback((resetAt?: number) => {
    localLearnerState.clearGuest();
    const guest = freshLearner(orderedPackIds[0], resetAt);
    localLearnerState.writeGuestPacks(guest.packs);
    show(guest);
  }, [orderedPackIds, show]);

  const resetStudy = useCallback(async (): Promise<boolean> => {
    const defaultPackId = orderedPackIds[0];
    if (!defaultPackId) return false;
    const currentUser = userRef.current;

    if (!currentUser) {
      const boundary = nextClientTimestamp(learnerRef.current?.packs);
      forgetStudyDays();
      startFreshGuest(boundary);
      setNotice("localResetDone");
      return true;
    }

    const firebase = firebaseClientRef.current;
    if (!firebase) {
      setNotice("resetNeedsConnection");
      return false;
    }
    setResetting(true);
    setNotice(null);
    guestPackMergeRef.current.active = false;
    startingOverRef.current = true;
    const generation = generationRef.current;
    try {
      const next = await firebase.resetCloudStudyState(
        currentUser.uid,
        defaultPackId,
      );
      if (
        generation !== generationRef.current ||
        userRef.current?.uid !== currentUser.uid
      ) {
        return false;
      }
      const fresh = resetLearner(next);
      localLearnerState.clearGuest();
      localLearnerState.writeAccount(currentUser.uid, fresh);
      forgetStudyDays();
      show(fresh);
      confirmedRef.current = { progress: true, favorites: true, cardPacks: true };
      setSyncState("synced");
      setNotice("accountResetDone");
      return true;
    } catch {
      setNotice("accountResetFailed");
      return false;
    } finally {
      startingOverRef.current = false;
      setResetting(false);
    }
  }, [forgetStudyDays, orderedPackIds, show, startFreshGuest]);

  const signIn = useCallback(async (guest: GuestStudy) => {
    setNotice(null);
    const firebase = firebaseClientRef.current;
    if (!firebase) {
      setNotice("syncPreparing");
      return;
    }
    try {
      await signInWithGuest(guest, () => firebase.signInWithGoogle());
    } catch (error) {
      // Closing the Google window is a choice, not a failure.
      if (!SILENT_SIGN_IN_CODES.has(errorCode(error))) setNotice("signInFailed");
    }
  }, []);

  const stopSync = useCallback(() => {
    generationRef.current += 1;
    unsubscribeCloud();
    stopStudyDaysSync();
  }, [stopStudyDaysSync, unsubscribeCloud]);

  /** Hands this device back to a guest. The account's study stays only in the cloud. */
  const leaveAccount = useCallback((uid: string | undefined, { keepUnsent }: { keepUnsent: boolean }) => {
    if (uid) localLearnerState.clearAccount(uid, { keepUnsent });
    forgetStudyDays({ keepUnsent });
    userRef.current = null;
    setUser(null);
    rememberSignedIn(false);
    startFreshGuest();
    setSyncState("local");
  }, [forgetStudyDays, startFreshGuest]);

  const signOut = useCallback(async () => {
    stopSync();
    leaveAccount(userRef.current?.uid, { keepUnsent: true });
    try {
      if (firebaseClientRef.current) {
        await firebaseClientRef.current.signOutFromFirebase();
      }
    } catch {
      // Local account state has already been isolated from the fresh guest session.
    } finally {
      setNotice("signedOut");
    }
  }, [leaveAccount, stopSync]);

  const deleteAccount = useCallback(async (): Promise<DeleteAccountResult> => {
    const currentUser = userRef.current;
    const firebase = firebaseClientRef.current;
    if (!currentUser || !firebase) return "failed";
    setNotice(null);
    try {
      const token = await currentUser.getIdTokenResult(true);
      if (Date.now() - Date.parse(token.authTime) > RECENT_SIGN_IN_MS) {
        return "needs-recent-sign-in";
      }
      await beforeAccountDeletedRef.current?.(token.token);
    } catch {
      return "failed";
    }

    // Listeners and the outbox must not react to the deletion or write anything back.
    stopSync();
    try {
      await firebase.deleteCloudStudyData(currentUser.uid);
    } catch {
      setSyncRestarts((count) => count + 1);
      return "failed";
    }
    try {
      await firebase.deleteAuthUser(currentUser);
    } catch {
      return "incomplete";
    }

    clearConversations(currentUser.uid);
    leaveAccount(currentUser.uid, { keepUnsent: false });
    setNotice("accountDeleted");
    return "deleted";
  }, [leaveAccount, stopSync]);

  const retry = useCallback(async () => {
    const currentUser = userRef.current;
    if (currentUser) {
      await flushOutboxes(currentUser.uid, generationRef.current);
    }
  }, [flushOutboxes]);

  const clearNotice = useCallback(() => setNotice(null), []);

  return {
    progress: learner?.progress.entries ?? NOTHING,
    studyDays,
    favorites: learner?.favorites.entries ?? NOTHING,
    openPackIds: learner?.packs.openPackIds ?? orderedPackIds.slice(0, 1),
    // Ready means the study state belongs to its expected owner: local
    // storage is hydrated and, on a device that was signed in, Firebase auth
    // has resolved. Building that queue before auth resolves would shuffle a
    // guest session that cloud sync immediately replaces, flashing and
    // swapping the first flashcard. Guests skip the wait entirely.
    ready: hydrated && authResolved,
    storageAvailable,
    user,
    syncState,
    firebaseConfigured,
    firebaseReady,
    notice,
    resetting,
    setStatus,
    setFavorite,
    openPack,
    resetStudy,
    signIn,
    signOut,
    deleteAccount,
    retry,
    clearNotice,
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";

import type {
  CardPackState,
  FavoriteEntry,
  FavoriteMap,
  Flashcard,
  NeutralDirection,
  ProgressEntry,
  ProgressMap,
  ProgressStatus,
  RecallOutcome,
  PackIdByCardId,
  StudyDayMap,
} from "../types";
import { isFirebaseConfigured } from "../lib/firebaseConfig";
import {
  loadFirebaseClient as loadDefaultFirebaseClient,
  type ProgressSyncFirebaseClient,
} from "../lib/firebaseLoader";
import type { NoticeKey } from "../lib/messages";
import { clearConversations } from "../lib/conversationStorage";
import { localFavorites } from "../lib/localFavorites";
import { localCardPacks } from "../lib/localCardPacks";
import { localProgress } from "../lib/localProgress";
import {
  canonicalProgressForCards,
  mergeCloudEntries,
  entriesAtResetBoundary,
  entriesSinceReset,
  entriesWithResetBoundary,
  mergeLocalEntries,
  mergePackStates,
  mergeGuestOpenPacks,
  nextClientTimestamp,
  nextRecallStats,
  nextReviewStage,
  unitKey,
  inferOpenPacksForPackStateMigration,
} from "../lib/study";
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
  signIn: () => Promise<void>;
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

interface TimestampedEntry {
  clientUpdatedAt: number;
}

function withoutAcknowledged<T extends TimestampedEntry>(
  outbox: Record<string, T>,
  cloud: Record<string, T>,
): Record<string, T> {
  const pending: Record<string, T> = {};
  for (const [key, entry] of Object.entries(outbox)) {
    if (!cloud[key] || cloud[key].clientUpdatedAt < entry.clientUpdatedAt) {
      pending[key] = entry;
    }
  }
  return pending;
}

function withoutSent<T extends TimestampedEntry>(
  latest: Record<string, T>,
  sent: Record<string, T>,
): Record<string, T> {
  const remaining: Record<string, T> = {};
  for (const [key, entry] of Object.entries(latest)) {
    if (sent[key]?.clientUpdatedAt !== entry.clientUpdatedAt) {
      remaining[key] = entry;
    }
  }
  return remaining;
}

function packStateForMigration(
  orderedPackIds: string[],
  packIdByCardId: PackIdByCardId,
  progress: ProgressMap,
  favorites: FavoriteMap,
): CardPackState {
  return {
    openPackIds: inferOpenPacksForPackStateMigration(
      orderedPackIds,
      packIdByCardId,
      progress,
      favorites,
    ),
    clientUpdatedAt: Date.now(),
    serverUpdatedAt: null,
    resetAt: 0,
    schemaVersion: 1,
  };
}

function mergeAvailablePackStates(
  fallback: CardPackState,
  ...states: Array<CardPackState | null>
): CardPackState {
  return states.reduce<CardPackState>(
    (merged, state) => (state ? mergePackStates(merged, state) : merged),
    fallback,
  );
}

function samePackState(left: CardPackState, right: CardPackState): boolean {
  return (
    left.resetAt === right.resetAt &&
    left.clientUpdatedAt === right.clientUpdatedAt &&
    left.openPackIds.length === right.openPackIds.length &&
    left.openPackIds.every((packId) => right.openPackIds.includes(packId))
  );
}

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
  const [progress, setProgress] = useState<ProgressMap>({});
  const [favorites, setFavorites] = useState<FavoriteMap>({});
  const [packState, setPackState] = useState<CardPackState | null>(null);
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

  const progressRef = useRef<ProgressMap>({});
  const favoritesRef = useRef<FavoriteMap>({});
  const packStateRef = useRef<CardPackState | null>(null);
  const firebaseClientRef = useRef<ProgressSyncFirebaseClient | null>(null);
  const userRef = useRef<User | null>(null);
  const generationRef = useRef(0);
  const beforeAccountDeletedRef = useRef(beforeAccountDeleted);
  // Bumped to run the auth and cloud subscriptions again after a failed deletion stopped them.
  const [syncRestarts, setSyncRestarts] = useState(0);
  const unsubscribeProgressRef = useRef<(() => void) | null>(null);
  const unsubscribeFavoritesRef = useRef<(() => void) | null>(null);
  const unsubscribeCardPacksRef = useRef<(() => void) | null>(null);
  const flushingRef = useRef(false);
  const guestPackMergeRef = useRef({ active: false, openPackIds: [] as string[] });
  const confirmedRef = useRef({ progress: false, favorites: false, cardPacks: false });
  // Set while this device resets the account: nothing studied on it may stay,
  // not even answers that a fast clock dates after the reset.
  const startingOverRef = useRef(false);
  // Reads the latest cloud progress and favorites again. They can arrive before
  // the Reset Boundary they belong to, and are ignored until it is known.
  const replayCloudRef = useRef<() => void>(() => undefined);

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
    resetAt: packState?.resetAt ?? null,
    synced: syncState === "synced",
    restarts: syncRestarts,
    loadFirebaseClient,
  });

  const replaceProgress = useCallback((next: ProgressMap) => {
    progressRef.current = next;
    setProgress(next);
  }, []);

  const replaceFavorites = useCallback((next: FavoriteMap) => {
    favoritesRef.current = next;
    setFavorites(next);
  }, []);

  const replacePackState = useCallback((next: CardPackState) => {
    packStateRef.current = next;
    setPackState(next);
  }, []);

  const adoptPackState = useCallback(
    (incoming: CardPackState, uid: string | null): CardPackState => {
      const current = packStateRef.current;
      const next = current ? mergePackStates(current, incoming) : incoming;
      const boundaryMoved = current !== null && next.resetAt > current.resetAt;
      if (boundaryMoved) {
        const keep = startingOverRef.current ? entriesAtResetBoundary : entriesSinceReset;
        const nextProgress = keep(progressRef.current, next.resetAt);
        const nextFavorites = keep(favoritesRef.current, next.resetAt);
        replaceProgress(nextProgress);
        replaceFavorites(nextFavorites);
        if (uid) {
          localProgress.writeUser(uid, nextProgress);
          localFavorites.writeUser(uid, nextFavorites);
          const pendingProgress = keep(
            localProgress.readOutbox(uid).value,
            next.resetAt,
          );
          const pendingFavorites = keep(
            localFavorites.readOutbox(uid).value,
            next.resetAt,
          );
          if (Object.keys(pendingProgress).length > 0) {
            localProgress.writeOutbox(uid, pendingProgress);
          } else {
            localProgress.clearOutbox(uid);
          }
          if (Object.keys(pendingFavorites).length > 0) {
            localFavorites.writeOutbox(uid, pendingFavorites);
          } else {
            localFavorites.clearOutbox(uid);
          }
        }
      }
      replacePackState(next);
      if (uid) localCardPacks.writeUser(uid, next);
      else localCardPacks.writeGuest(next);
      if (boundaryMoved && uid) replayCloudRef.current();
      return next;
    },
    [replaceFavorites, replacePackState, replaceProgress],
  );

  const settleSyncState = useCallback((uid: string) => {
    const progressPending = Object.keys(localProgress.readOutbox(uid).value).length > 0;
    const favoritesPending = Object.keys(localFavorites.readOutbox(uid).value).length > 0;
    const cardPacksPending = localCardPacks.readOutbox(uid).value !== null;
    if (
      !progressPending &&
      !favoritesPending &&
      !cardPacksPending &&
      confirmedRef.current.progress &&
      confirmedRef.current.favorites &&
      confirmedRef.current.cardPacks
    ) {
      localProgress.clearGuest();
      localFavorites.clearGuest();
      localCardPacks.clearGuest();
      setSyncState("synced");
    } else {
      setSyncState("syncing");
    }
  }, []);

  // flushOutboxes re-enqueues itself after a successful flush while entries
  // remain pending. The self call goes through a ref because a callback
  // cannot memoize a reference to itself.
  const flushOutboxesRef = useRef<(uid: string, generation: number) => Promise<void>>(
    async () => {},
  );

  const flushOutboxes = useCallback(
    async (uid: string, generation: number) => {
      if (flushingRef.current || generation !== generationRef.current) return;
      const pendingCardPacks = localCardPacks.readOutbox(uid).value;
      if (
        Object.keys(localProgress.readOutbox(uid).value).length === 0 &&
        Object.keys(localFavorites.readOutbox(uid).value).length === 0 &&
        !pendingCardPacks
      ) {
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
          adoptPackState(merged, uid);
          const latest = localCardPacks.readOutbox(uid).value;
          if (latest && samePackState(latest, pendingCardPacks)) {
            localCardPacks.clearOutbox(uid);
          }
          confirmedRef.current.cardPacks = true;
        }
        const activeResetAt = packStateRef.current?.resetAt ?? 0;
        // Pack transactions can wait on the network. Snapshot the outboxes
        // afterward so changes queued during that wait are included.
        const pendingProgress = entriesWithResetBoundary(
          entriesAtResetBoundary(
            canonicalProgressForCards(cards, localProgress.readOutbox(uid).value),
            activeResetAt,
          ),
          activeResetAt,
        );
        const pendingFavorites = entriesAtResetBoundary(
          localFavorites.readOutbox(uid).value,
          activeResetAt,
        );
        if (Object.keys(pendingProgress).length > 0) {
          localProgress.writeOutbox(uid, pendingProgress);
        } else {
          localProgress.clearOutbox(uid);
        }
        await Promise.all([
          firebase.writeCloudProgressBatch(uid, pendingProgress),
          firebase.writeCloudFavoritesBatch(uid, pendingFavorites),
        ]);
        if (generation !== generationRef.current || userRef.current?.uid !== uid) return;

        const remainingProgress = withoutSent(
          localProgress.readOutbox(uid).value,
          pendingProgress,
        ) as ProgressMap;
        const remainingFavorites = withoutSent(
          localFavorites.readOutbox(uid).value,
          pendingFavorites,
        ) as FavoriteMap;

        if (Object.keys(remainingProgress).length > 0) {
          localProgress.writeOutbox(uid, remainingProgress);
        } else {
          localProgress.clearOutbox(uid);
        }
        if (Object.keys(remainingFavorites).length > 0) {
          localFavorites.writeOutbox(uid, remainingFavorites);
        } else {
          localFavorites.clearOutbox(uid);
        }

        if (Object.keys(pendingProgress).length > 0) {
          confirmedRef.current.progress = true;
        }
        if (Object.keys(pendingFavorites).length > 0) {
          confirmedRef.current.favorites = true;
        }
        settleSyncState(uid);
        setNotice((current) => current === "willSyncWhenOnline" ? null : current);
        succeeded = true;
      } catch {
        if (generation === generationRef.current) {
          setSyncState(
            typeof navigator !== "undefined" && !navigator.onLine
              ? "offline"
              : "error",
          );
          setNotice("willSyncWhenOnline");
        }
      } finally {
        flushingRef.current = false;
        const currentUser = userRef.current;
        if (currentUser && (succeeded || generation !== generationRef.current)) {
          const stillPending =
            Object.keys(localProgress.readOutbox(currentUser.uid).value).length > 0 ||
            Object.keys(localFavorites.readOutbox(currentUser.uid).value).length > 0 ||
            localCardPacks.readOutbox(currentUser.uid).value !== null;
          if (stillPending) void flushOutboxesRef.current(currentUser.uid, generationRef.current);
        }
      }
    },
    [adoptPackState, cards, orderedPackIds, packIdByCardId, settleSyncState],
  );

  useEffect(() => {
    flushOutboxesRef.current = flushOutboxes;
  }, [flushOutboxes]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration of
       localStorage state into React; reading storage during render would be a
       side effect and break strict-mode double invocation. */
    const guestProgress = localProgress.readGuest();
    const guestFavorites = localFavorites.readGuest();
    const storedGuestPacks = localCardPacks.readGuest();
    const initialPackState =
      storedGuestPacks.value ??
      packStateForMigration(
        orderedPackIds,
        packIdByCardId,
        guestProgress.value,
        guestFavorites.value,
      );
    replaceProgress(guestProgress.value);
    replaceFavorites(guestFavorites.value);
    replacePackState(initialPackState);
    if (!storedGuestPacks.value) localCardPacks.writeGuest(initialPackState);
    setStorageAvailable(
      guestProgress.available && guestFavorites.available && storedGuestPacks.available,
    );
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
            guestPackMergeRef.current.active = false;
            unsubscribeProgressRef.current?.();
            unsubscribeFavoritesRef.current?.();
            unsubscribeCardPacksRef.current?.();
            unsubscribeProgressRef.current = null;
            unsubscribeFavoritesRef.current = null;
            unsubscribeCardPacksRef.current = null;
            userRef.current = nextUser;
            setUser(nextUser);
            rememberSignedIn(nextUser !== null);
            // The first callback — user or null — is the app's authoritative
            // signal that guest/account state can be trusted for the first
            // queue build.
            setAuthResolved(true);

            if (!nextUser) {
              const nextGuestProgress = localProgress.readGuest();
              const nextGuestFavorites = localFavorites.readGuest();
              const storedPacks = localCardPacks.readGuest();
              const nextGuestPacks =
                storedPacks.value ??
                packStateForMigration(
                  orderedPackIds,
                  packIdByCardId,
                  nextGuestProgress.value,
                  nextGuestFavorites.value,
                );
              replaceProgress(nextGuestProgress.value);
              replaceFavorites(nextGuestFavorites.value);
              replacePackState(nextGuestPacks);
              if (!storedPacks.value) localCardPacks.writeGuest(nextGuestPacks);
              setStorageAvailable(
                nextGuestProgress.available &&
                  nextGuestFavorites.available &&
                  storedPacks.available,
              );
              setSyncState("local");
              return;
            }

            const guestProgress = localProgress.readGuest().value;
            const guestFavorites = localFavorites.readGuest().value;
            const combinedProgress = mergeLocalEntries(
              guestProgress,
              localProgress.readUser(nextUser.uid).value,
              localProgress.readOutbox(nextUser.uid).value,
            );
            const combinedFavorites = mergeLocalEntries(
              guestFavorites,
              localFavorites.readUser(nextUser.uid).value,
              localFavorites.readOutbox(nextUser.uid).value,
            );
            const guestPackState = localCardPacks.readGuest().value;
            const guestInferredPackState = packStateForMigration(
              orderedPackIds,
              packIdByCardId,
              guestProgress,
              guestFavorites,
            );
            const accountProgress = mergeLocalEntries(
              localProgress.readUser(nextUser.uid).value,
              localProgress.readOutbox(nextUser.uid).value,
            );
            const accountFavorites = mergeLocalEntries(
              localFavorites.readUser(nextUser.uid).value,
              localFavorites.readOutbox(nextUser.uid).value,
            );
            const accountPackState = mergeAvailablePackStates(
              packStateForMigration(
                orderedPackIds,
                packIdByCardId,
                accountProgress,
                accountFavorites,
              ),
              localCardPacks.readUser(nextUser.uid).value,
              localCardPacks.readOutbox(nextUser.uid).value,
            );
            guestPackMergeRef.current = {
              active: true,
              openPackIds: orderedPackIds.filter(
                (packId) =>
                  guestPackState?.openPackIds.includes(packId) ||
                  guestInferredPackState.openPackIds.includes(packId),
              ),
            };
            const localPackState = mergeGuestOpenPacks(
              orderedPackIds,
              accountPackState,
              guestPackState,
              guestInferredPackState.openPackIds,
            );
            const localProgressState = entriesSinceReset(
              combinedProgress,
              localPackState.resetAt,
            );
            const localFavoriteState = entriesSinceReset(
              combinedFavorites,
              localPackState.resetAt,
            );
            const progressMigration = entriesWithResetBoundary(
              canonicalProgressForCards(
                cards,
                entriesSinceReset(
                  mergeLocalEntries(localProgress.readOutbox(nextUser.uid).value, guestProgress),
                  localPackState.resetAt,
                ),
              ),
              localPackState.resetAt,
            );
            const favoriteMigration = entriesWithResetBoundary(
              entriesSinceReset(
                mergeLocalEntries(localFavorites.readOutbox(nextUser.uid).value, guestFavorites),
                localPackState.resetAt,
              ),
              localPackState.resetAt,
            );

            if (Object.keys(progressMigration).length > 0) {
              localProgress.writeOutbox(nextUser.uid, progressMigration);
            }
            if (Object.keys(favoriteMigration).length > 0) {
              localFavorites.writeOutbox(nextUser.uid, favoriteMigration);
            }
            replaceProgress(localProgressState);
            replaceFavorites(localFavoriteState);
            replacePackState(localPackState);
            localProgress.writeUser(nextUser.uid, localProgressState);
            localFavorites.writeUser(nextUser.uid, localFavoriteState);
            localCardPacks.writeUser(nextUser.uid, localPackState);
            localCardPacks.writeOutbox(nextUser.uid, localPackState);
            setSyncState("syncing");

            const replays: { progress?: () => void; favorites?: () => void } = {};
            replayCloudRef.current = () => {
              replays.progress?.();
              replays.favorites?.();
            };

            const receiveProgress: Parameters<typeof firebase.observeCloudProgress>[1] =
              (cloud, serverConfirmed, pendingWrites) => {
                replays.progress = () => receiveProgress(cloud, serverConfirmed, pendingWrites);
                if (
                  generation !== generationRef.current ||
                  userRef.current?.uid !== nextUser.uid
                ) {
                  return;
                }
                const currentOutbox = localProgress.readOutbox(nextUser.uid).value;
                const localState = mergeLocalEntries(
                  progressRef.current,
                  currentOutbox,
                );
                const boundary = packStateRef.current?.resetAt ?? 0;
                const compatibleCloud = entriesAtResetBoundary(cloud, boundary);
                const canonicalLocalState = canonicalProgressForCards(cards, localState);
                const canonicalCloud = canonicalProgressForCards(cards, compatibleCloud);
                const { merged: canonicalMerged, localWinners } = mergeCloudEntries(
                  canonicalLocalState,
                  canonicalCloud,
                );
                const merged = mergeLocalEntries(
                  localState,
                  compatibleCloud,
                  canonicalMerged,
                );
                replaceProgress(merged);
                localProgress.writeUser(nextUser.uid, merged);

                const serverHasAcknowledged = serverConfirmed && !pendingWrites;
                if (serverHasAcknowledged) confirmedRef.current.progress = true;
                const remaining = serverHasAcknowledged
                  ? (withoutAcknowledged(currentOutbox, canonicalCloud) as ProgressMap)
                  : currentOutbox;
                if (Object.keys(remaining).length > 0) {
                  localProgress.writeOutbox(nextUser.uid, remaining);
                } else {
                  localProgress.clearOutbox(nextUser.uid);
                }

                const uploads = entriesWithResetBoundary(
                  canonicalProgressForCards(
                    cards,
                    mergeLocalEntries(remaining, localWinners),
                  ),
                  boundary,
                );
                if (serverHasAcknowledged && Object.keys(uploads).length > 0) {
                  localProgress.writeOutbox(nextUser.uid, uploads);
                  void flushOutboxes(nextUser.uid, generation);
                } else if (serverHasAcknowledged) {
                  settleSyncState(nextUser.uid);
                }
              };
            unsubscribeProgressRef.current = firebase.observeCloudProgress(
              nextUser.uid,
              receiveProgress,
              () => {
                if (generation === generationRef.current) {
                  setSyncState(
                    typeof navigator !== "undefined" && !navigator.onLine
                      ? "offline"
                      : "error",
                  );
                }
              },
            );

            const receiveFavorites: Parameters<typeof firebase.observeCloudFavorites>[1] =
              (cloud, serverConfirmed, pendingWrites) => {
                replays.favorites = () => receiveFavorites(cloud, serverConfirmed, pendingWrites);
                if (
                  generation !== generationRef.current ||
                  userRef.current?.uid !== nextUser.uid
                ) {
                  return;
                }
                const currentOutbox = localFavorites.readOutbox(nextUser.uid).value;
                const localState = mergeLocalEntries(
                  favoritesRef.current,
                  currentOutbox,
                );
                const boundary = packStateRef.current?.resetAt ?? 0;
                const compatibleCloud = entriesAtResetBoundary(cloud, boundary);
                const { merged, localWinners } = mergeCloudEntries(localState, compatibleCloud);
                replaceFavorites(merged);
                localFavorites.writeUser(nextUser.uid, merged);

                const serverHasAcknowledged = serverConfirmed && !pendingWrites;
                if (serverHasAcknowledged) confirmedRef.current.favorites = true;
                const remaining = serverHasAcknowledged
                  ? (withoutAcknowledged(currentOutbox, compatibleCloud) as FavoriteMap)
                  : currentOutbox;
                if (Object.keys(remaining).length > 0) {
                  localFavorites.writeOutbox(nextUser.uid, remaining);
                } else {
                  localFavorites.clearOutbox(nextUser.uid);
                }

                const uploads = mergeLocalEntries(remaining, localWinners);
                if (serverHasAcknowledged && Object.keys(uploads).length > 0) {
                  localFavorites.writeOutbox(nextUser.uid, uploads);
                  void flushOutboxes(nextUser.uid, generation);
                } else if (serverHasAcknowledged) {
                  settleSyncState(nextUser.uid);
                }
              };
            unsubscribeFavoritesRef.current = firebase.observeCloudFavorites(
              nextUser.uid,
              receiveFavorites,
              () => {
                if (generation === generationRef.current) {
                  setSyncState(
                    typeof navigator !== "undefined" && !navigator.onLine
                      ? "offline"
                      : "error",
                  );
                }
              },
            );

            unsubscribeCardPacksRef.current = firebase.observeCloudCardPackState(
              nextUser.uid,
              (cloud, serverConfirmed, pendingWrites) => {
                if (
                  generation !== generationRef.current ||
                  userRef.current?.uid !== nextUser.uid
                ) {
                  return;
                }
                const current =
                  localCardPacks.readOutbox(nextUser.uid).value ??
                  packStateRef.current ??
                  localPackState;
                const merged = cloud ? mergePackStates(current, cloud) : current;
                adoptPackState(merged, nextUser.uid);
                const serverHasAcknowledged = serverConfirmed && !pendingWrites;
                if (serverHasAcknowledged) {
                  confirmedRef.current.cardPacks = true;
                  if (cloud && samePackState(merged, cloud)) {
                    localCardPacks.clearOutbox(nextUser.uid);
                    settleSyncState(nextUser.uid);
                  } else {
                    localCardPacks.writeOutbox(nextUser.uid, merged);
                    void flushOutboxes(nextUser.uid, generation);
                  }
                }
              },
              () => {
                if (generation === generationRef.current) setSyncState("error");
              },
            );

            void flushOutboxes(nextUser.uid, generation);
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
      unsubscribeProgressRef.current?.();
      unsubscribeFavoritesRef.current?.();
      unsubscribeCardPacksRef.current?.();
      unsubscribeAuth();
      window.removeEventListener("online", handleOnline);
    };
  }, [
    cards,
    flushOutboxes,
    adoptPackState,
    orderedPackIds,
    packIdByCardId,
    replaceFavorites,
    replacePackState,
    replaceProgress,
    settleSyncState,
    firebaseConfigured,
    syncRestarts,
  ]);

  const setStatus = useCallback(
    (
      cardId: string,
      direction: NeutralDirection,
      status: ProgressStatus,
      outcome?: RecallOutcome,
    ) => {
      const key = unitKey(cardId, direction);
      const previous = progressRef.current[key];
      const now = Date.now();
      const reviewStage = nextReviewStage(previous, status, now);
      const { lapses, streak } = nextRecallStats(previous, outcome);
      const entry: ProgressEntry = {
        cardId,
        direction,
        status,
        clientUpdatedAt: nextClientTimestamp(previous, now),
        serverUpdatedAt: null,
        resetAt: packStateRef.current?.resetAt ?? 0,
        schemaVersion: 2,
        ...(reviewStage ? { reviewStage } : {}),
        ...(lapses ? { lapses } : {}),
        ...(streak ? { streak } : {}),
      };
      const next = { ...progressRef.current, [key]: entry };
      recordStudyDay(progressRef.current, next, outcome);
      replaceProgress(next);

      const currentUser = userRef.current;
      if (!currentUser) {
        if (!localProgress.writeGuest(next)) setStorageAvailable(false);
        return;
      }

      localProgress.writeUser(currentUser.uid, next);
      const outbox = {
        ...localProgress.readOutbox(currentUser.uid).value,
        [key]: entry,
      };
      localProgress.writeOutbox(currentUser.uid, outbox);
      confirmedRef.current.progress = false;
      setSyncState("syncing");
      void flushOutboxes(currentUser.uid, generationRef.current);
    },
    [flushOutboxes, recordStudyDay, replaceProgress],
  );

  const setFavorite = useCallback(
    (cardId: string, favorite: boolean) => {
      const entry: FavoriteEntry = {
        cardId,
        favorite,
        clientUpdatedAt: nextClientTimestamp(favoritesRef.current[cardId]),
        serverUpdatedAt: null,
        resetAt: packStateRef.current?.resetAt ?? 0,
        schemaVersion: 2,
      };
      const next = { ...favoritesRef.current, [cardId]: entry };
      replaceFavorites(next);

      const currentUser = userRef.current;
      if (!currentUser) {
        if (!localFavorites.writeGuest(next)) setStorageAvailable(false);
        return;
      }

      localFavorites.writeUser(currentUser.uid, next);
      const outbox = {
        ...localFavorites.readOutbox(currentUser.uid).value,
        [cardId]: entry,
      };
      localFavorites.writeOutbox(currentUser.uid, outbox);
      confirmedRef.current.favorites = false;
      setSyncState("syncing");
      void flushOutboxes(currentUser.uid, generationRef.current);
    },
    [flushOutboxes, replaceFavorites],
  );

  const openPack = useCallback(
    (packId: string) => {
      if (!orderedPackIds.includes(packId)) return;
      const current =
        packStateRef.current ??
        packStateForMigration(
          orderedPackIds,
          packIdByCardId,
          progressRef.current,
          favoritesRef.current,
        );
      if (current.openPackIds.includes(packId)) return;
      const next: CardPackState = {
        ...current,
        openPackIds: [...current.openPackIds, packId].sort(),
        clientUpdatedAt: nextClientTimestamp(current),
        serverUpdatedAt: null,
      };
      replacePackState(next);

      const currentUser = userRef.current;
      if (!currentUser) {
        if (!localCardPacks.writeGuest(next)) setStorageAvailable(false);
        return;
      }
      localCardPacks.writeUser(currentUser.uid, next);
      localCardPacks.writeOutbox(currentUser.uid, next);
      confirmedRef.current.cardPacks = false;
      setSyncState("syncing");
      void flushOutboxes(currentUser.uid, generationRef.current);
    },
    [flushOutboxes, orderedPackIds, packIdByCardId, replacePackState],
  );

  const resetStudy = useCallback(async (): Promise<boolean> => {
    const defaultPackId = orderedPackIds[0];
    if (!defaultPackId) return false;
    const currentUser = userRef.current;

    if (!currentUser) {
      const boundary = nextClientTimestamp(packStateRef.current ?? undefined);
      const next: CardPackState = {
        openPackIds: [defaultPackId],
        clientUpdatedAt: boundary,
        serverUpdatedAt: null,
        resetAt: boundary,
        schemaVersion: 1,
      };
      localProgress.clearGuest();
      localFavorites.clearGuest();
      forgetStudyDays();
      localCardPacks.writeGuest(next);
      replaceProgress({});
      replaceFavorites({});
      replacePackState(next);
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
      localProgress.clearGuest();
      localFavorites.clearGuest();
      localCardPacks.clearGuest();
      localProgress.clearUser(currentUser.uid);
      localFavorites.clearUser(currentUser.uid);
      localProgress.clearOutbox(currentUser.uid);
      localFavorites.clearOutbox(currentUser.uid);
      forgetStudyDays();
      localCardPacks.writeUser(currentUser.uid, next);
      localCardPacks.clearOutbox(currentUser.uid);
      replaceProgress({});
      replaceFavorites({});
      replacePackState(next);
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
  }, [forgetStudyDays, orderedPackIds, replaceFavorites, replacePackState, replaceProgress]);

  const signIn = useCallback(async () => {
    setNotice(null);
    const firebase = firebaseClientRef.current;
    if (!firebase) {
      setNotice("syncPreparing");
      return;
    }
    try {
      await firebase.signInWithGoogle();
    } catch (error) {
      // Closing the Google window is a choice, not a failure.
      if (!SILENT_SIGN_IN_CODES.has(errorCode(error))) setNotice("signInFailed");
    }
  }, []);

  const stopSync = useCallback(() => {
    generationRef.current += 1;
    unsubscribeProgressRef.current?.();
    unsubscribeFavoritesRef.current?.();
    unsubscribeCardPacksRef.current?.();
    unsubscribeProgressRef.current = null;
    unsubscribeFavoritesRef.current = null;
    unsubscribeCardPacksRef.current = null;
    stopStudyDaysSync();
  }, [stopStudyDaysSync]);

  const signOut = useCallback(async () => {
    const currentUser = userRef.current;
    stopSync();
    if (currentUser) {
      localProgress.clearUser(currentUser.uid);
      localFavorites.clearUser(currentUser.uid);
      localCardPacks.clearUser(currentUser.uid);
    }
    localProgress.clearGuest();
    localFavorites.clearGuest();
    localCardPacks.clearGuest();
    forgetStudyDays({ keepUnsent: true });
    userRef.current = null;
    setUser(null);
    rememberSignedIn(false);
    replaceProgress({});
    replaceFavorites({});
    const freshGuestPacks: CardPackState = {
      openPackIds: orderedPackIds.slice(0, 1),
      clientUpdatedAt: Date.now(),
      serverUpdatedAt: null,
      resetAt: 0,
      schemaVersion: 1,
    };
    replacePackState(freshGuestPacks);
    localCardPacks.writeGuest(freshGuestPacks);
    setSyncState("local");
    try {
      if (firebaseClientRef.current) {
        await firebaseClientRef.current.signOutFromFirebase();
      }
    } catch {
      // Local account state has already been isolated from the fresh guest session.
    } finally {
      setNotice("signedOut");
    }
  }, [forgetStudyDays, orderedPackIds, replaceFavorites, replacePackState, replaceProgress, stopSync]);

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

    localProgress.clearUser(currentUser.uid);
    localFavorites.clearUser(currentUser.uid);
    localCardPacks.clearUser(currentUser.uid);
    localProgress.clearOutbox(currentUser.uid);
    localFavorites.clearOutbox(currentUser.uid);
    localCardPacks.clearOutbox(currentUser.uid);
    clearConversations(currentUser.uid);
    localProgress.clearGuest();
    localFavorites.clearGuest();
    localCardPacks.clearGuest();
    forgetStudyDays();
    userRef.current = null;
    setUser(null);
    rememberSignedIn(false);
    replaceProgress({});
    replaceFavorites({});
    const freshGuestPacks: CardPackState = {
      openPackIds: orderedPackIds.slice(0, 1),
      clientUpdatedAt: Date.now(),
      serverUpdatedAt: null,
      resetAt: 0,
      schemaVersion: 1,
    };
    replacePackState(freshGuestPacks);
    localCardPacks.writeGuest(freshGuestPacks);
    setSyncState("local");
    setNotice("accountDeleted");
    return "deleted";
  }, [forgetStudyDays, orderedPackIds, replaceFavorites, replacePackState, replaceProgress, stopSync]);

  const retry = useCallback(async () => {
    const currentUser = userRef.current;
    if (currentUser) {
      await flushOutboxes(currentUser.uid, generationRef.current);
    }
  }, [flushOutboxes]);

  const clearNotice = useCallback(() => setNotice(null), []);

  return {
    progress,
    studyDays,
    favorites,
    openPackIds: packState?.openPackIds ?? orderedPackIds.slice(0, 1),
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

import { useCallback, useEffect, useState } from "react";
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
import { loadFirebaseClient as loadDefaultFirebaseClient, type CloudClient } from "../lib/firebaseLoader";
import type { GuestStudy } from "../lib/guestStudy";
import { LearnerModel, type DeleteAccountResult, type SyncState } from "../lib/learnerModel";
import type { NoticeKey } from "../lib/messages";

export interface ProgressSyncDependencies {
  firebaseConfigured: boolean;
  loadFirebaseClient: () => Promise<CloudClient>;
}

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

interface UseProgressSyncOptions {
  /** The cards and packs of the page, which stay the same while it is open. */
  cards: Flashcard[];
  orderedPackIds: string[];
  packIdByCardId: PackIdByCardId;
  /** See `LearnerModel.deleteAccount`. */
  beforeAccountDeleted?: (idToken: string) => Promise<void>;
}

const NOTHING = {};

const defaultDependencies: ProgressSyncDependencies = {
  firebaseConfigured: isFirebaseConfigured,
  loadFirebaseClient: loadDefaultFirebaseClient,
};

/** Connects the learner, saved here and synced with their account, to React. */
export function useProgressSync(
  { cards, orderedPackIds, packIdByCardId, beforeAccountDeleted }: UseProgressSyncOptions,
  { firebaseConfigured, loadFirebaseClient }: ProgressSyncDependencies = defaultDependencies,
): UseProgressSyncResult {
  const [model] = useState(() => new LearnerModel({
    catalog: { cards, orderedPackIds, packIdByCardId }, firebaseConfigured, loadFirebaseClient,
  }));
  // Not useSyncExternalStore: it renders at once, so an answer would show for a
  // moment before the session, changed in the same step, moves to the next card.
  const [view, setView] = useState(model.view);
  useEffect(() => model.start(setView), [model]);

  const setStatus = useCallback<UseProgressSyncResult["setStatus"]>(
    (cardId, direction, status, outcome) => model.answer({ cardId, direction, status, outcome }),
    [model],
  );
  const deleteAccount = useCallback(
    () => model.deleteAccount(beforeAccountDeleted),
    [model, beforeAccountDeleted],
  );

  const { state } = view;
  return {
    progress: state?.progress.entries ?? NOTHING,
    studyDays: state?.studyDays.entries ?? NOTHING,
    favorites: state?.favorites.entries ?? NOTHING,
    openPackIds: state?.packs.openPackIds ?? orderedPackIds.slice(0, 1),
    // Ready means the study state belongs to its expected owner: it was read from
    // this browser and, on a device that was signed in, Firebase auth has resolved.
    // Building the queue before auth resolves would shuffle a guest session that
    // cloud sync immediately replaces, flashing and swapping the first flashcard.
    // Guests skip the wait entirely.
    ready: state !== null && view.authResolved,
    storageAvailable: view.storageAvailable,
    user: view.user,
    syncState: view.syncState,
    firebaseConfigured,
    firebaseReady: view.firebaseReady,
    notice: view.notice,
    resetting: view.resetting,
    setStatus,
    setFavorite: model.setFavorite,
    openPack: model.openPack,
    resetStudy: model.resetStudy,
    signIn: model.signIn,
    signOut: model.signOut,
    deleteAccount,
    retry: model.retry,
    clearNotice: model.clearNotice,
  };
}

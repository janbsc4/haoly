import type { CardPackState } from "../types";
import { forgetGuestDiscarded } from "./guestStudy";
import type { LearnerState, SavedLearner, Synced } from "./learnerState";
import { localCardPacks } from "./localCardPacks";
import { localFavorites } from "./localFavorites";
import { localProgress } from "./localProgress";
import type { LocalStateStore } from "./localStateStore";

/**
 * A learner's state in this browser. What an account has not received yet is
 * kept apart, so that it survives signing out, and is read again each time:
 * another tab may have added to it.
 */
export const localLearnerState = {
  readGuest(): SavedLearner & { available: boolean } {
    const [progress, favorites, packs] = [localProgress.readGuest(), localFavorites.readGuest(), localCardPacks.readGuest()];
    return {
      progress: { entries: progress.value, unsent: {} },
      favorites: { entries: favorites.value, unsent: {} },
      packs: packs.value,
      unsentPacks: null,
      available: progress.available && favorites.available && packs.available,
    };
  },

  readAccount(uid: string): SavedLearner {
    return {
      progress: { entries: localProgress.readUser(uid).value, unsent: localProgress.readOutbox(uid).value },
      favorites: { entries: localFavorites.readUser(uid).value, unsent: localFavorites.readOutbox(uid).value },
      packs: localCardPacks.readUser(uid).value,
      unsentPacks: localCardPacks.readOutbox(uid).value,
    };
  },

  /** `state` with what is waiting to be sent, from this tab or another. */
  withUnsent(uid: string, state: LearnerState): LearnerState {
    return {
      ...state,
      progress: { ...state.progress, unsent: localProgress.readOutbox(uid).value },
      favorites: { ...state.favorites, unsent: localFavorites.readOutbox(uid).value },
      unsentPacks: localCardPacks.readOutbox(uid).value,
    };
  },

  /** Writes what differs from `before`. Returns false when the browser refuses. */
  writeGuest({ progress, favorites, packs }: LearnerState, before: LearnerState): boolean {
    return [
      progress.entries === before.progress.entries || localProgress.writeGuest(progress.entries),
      favorites.entries === before.favorites.entries || localFavorites.writeGuest(favorites.entries),
      packs === before.packs || localCardPacks.writeGuest(packs),
    ].every(Boolean);
  },

  writeGuestPacks(packs: CardPackState): void {
    localCardPacks.writeGuest(packs);
  },

  /** Writes what differs from `before`, or everything. Returns false when the browser refuses. */
  writeAccount(uid: string, { progress, favorites, packs, unsentPacks }: LearnerState, before?: LearnerState): boolean {
    return [
      writeEntries(localProgress, uid, progress, before?.progress),
      writeEntries(localFavorites, uid, favorites, before?.favorites),
      packs === before?.packs || localCardPacks.writeUser(uid, packs),
      unsentPacks === before?.unsentPacks ||
        (unsentPacks ? localCardPacks.writeOutbox(uid, unsentPacks) : localCardPacks.clearOutbox(uid)),
    ].every(Boolean);
  },

  clearGuest(): void {
    forgetGuestDiscarded();
    for (const store of [localProgress, localFavorites, localCardPacks]) store.clearGuest();
  },

  clearAccount(uid: string, { keepUnsent }: { keepUnsent: boolean }): void {
    for (const store of [localProgress, localFavorites, localCardPacks]) {
      store.clearUser(uid);
      if (!keepUnsent) store.clearOutbox(uid);
    }
  },
};

function writeEntries<T>(
  store: LocalStateStore<Record<string, T>>, uid: string, { entries, unsent }: Synced<T>, before?: Synced<T>,
): boolean {
  return [
    entries === before?.entries || store.writeUser(uid, entries),
    unsent === before?.unsent ||
      (Object.keys(unsent).length > 0 ? store.writeOutbox(uid, unsent) : store.clearOutbox(uid)),
  ].every(Boolean);
}

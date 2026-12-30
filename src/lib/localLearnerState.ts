import type { CardPackState, StudyDayMap } from "../types";
import { forgetGuestDiscarded } from "./guestStudy";
import type { LearnerState, SavedLearner, Synced } from "./learnerState";
import { localCardPacks } from "./localCardPacks";
import { localFavorites } from "./localFavorites";
import { localProgress } from "./localProgress";
import { localStudyDays } from "./localStudyDays";
import type { LocalStateStore } from "./localStateStore";

type EntryStore<T> = LocalStateStore<Record<string, T>>;

const stores = [localProgress, localFavorites, localStudyDays, localCardPacks];

/**
 * A learner's state in this browser. What an account has not received yet is
 * kept apart, so that it survives signing out, and is read again each time:
 * another tab may have added to it.
 */
export const localLearnerState = {
  readGuest(): SavedLearner & { available: boolean } {
    const [progress, favorites, studyDays, packs] = [
      localProgress.readGuest(), localFavorites.readGuest(), localStudyDays.readGuest(), localCardPacks.readGuest(),
    ];
    return {
      progress: { entries: progress.value, unsent: {} },
      favorites: { entries: favorites.value, unsent: {} },
      studyDays: { entries: studyDays.value, unsent: {} },
      packs: packs.value,
      unsentPacks: null,
      available: [progress, favorites, studyDays, packs].every(({ available }) => available),
    };
  },

  readAccount(uid: string): SavedLearner {
    return {
      progress: readEntries(localProgress, uid),
      favorites: readEntries(localFavorites, uid),
      studyDays: readEntries(localStudyDays, uid),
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
      studyDays: {
        ...state.studyDays,
        entries: withOtherTabs(state.studyDays.entries, localStudyDays.readUser(uid).value, state.packs.resetAt),
        unsent: localStudyDays.readOutbox(uid).value,
      },
      unsentPacks: localCardPacks.readOutbox(uid).value,
    };
  },

  /** Writes what differs from `before`. Returns false when the browser refuses. */
  writeGuest({ progress, favorites, studyDays, packs }: LearnerState, before: LearnerState): boolean {
    return [
      progress.entries === before.progress.entries || localProgress.writeGuest(progress.entries),
      favorites.entries === before.favorites.entries || localFavorites.writeGuest(favorites.entries),
      studyDays.entries === before.studyDays.entries || localStudyDays.writeGuest(studyDays.entries),
      packs === before.packs || localCardPacks.writeGuest(packs),
    ].every(Boolean);
  },

  writeGuestPacks(packs: CardPackState): void {
    localCardPacks.writeGuest(packs);
  },

  /** Writes what differs from `before`, or everything. Returns false when the browser refuses. */
  writeAccount(
    uid: string, { progress, favorites, studyDays, packs, unsentPacks }: LearnerState, before?: LearnerState,
  ): boolean {
    return [
      writeEntries(localProgress, uid, progress, before?.progress),
      writeEntries(localFavorites, uid, favorites, before?.favorites),
      writeEntries(localStudyDays, uid, studyDays, before?.studyDays),
      packs === before?.packs || localCardPacks.writeUser(uid, packs),
      unsentPacks === before?.unsentPacks ||
        (unsentPacks ? localCardPacks.writeOutbox(uid, unsentPacks) : localCardPacks.clearOutbox(uid)),
    ].every(Boolean);
  },

  clearGuest(): void {
    forgetGuestDiscarded();
    for (const store of stores) store.clearGuest();
  },

  clearAccount(uid: string, { keepUnsent }: { keepUnsent: boolean }): void {
    for (const store of stores) {
      store.clearUser(uid);
      if (!keepUnsent) store.clearOutbox(uid);
    }
  },
};

/** Tabs share today's record, so each counts on from what the others saved. */
function withOtherTabs(own: StudyDayMap, saved: StudyDayMap, resetAt: number): StudyDayMap {
  if (own === saved) return own;
  const newer = Object.entries(saved).filter(([key, day]) =>
    day.resetAt === resetAt && day.clientUpdatedAt > (own[key]?.clientUpdatedAt ?? -1));
  return newer.length > 0 ? { ...own, ...Object.fromEntries(newer) } : own;
}

function readEntries<T>(store: EntryStore<T>, uid: string): Synced<T> {
  const cursor = store.readCursor(uid);
  return {
    entries: store.readUser(uid).value,
    unsent: store.readOutbox(uid).value,
    ...(cursor ? { cursor } : {}),
  };
}

function writeEntries<T>(
  store: EntryStore<T>, uid: string, { entries, unsent, cursor }: Synced<T>, before?: Synced<T>,
): boolean {
  return [
    (entries === before?.entries && cursor === before.cursor) || store.writeUser(uid, entries, cursor),
    unsent === before?.unsent ||
      (Object.keys(unsent).length > 0 ? store.writeOutbox(uid, unsent) : store.clearOutbox(uid)),
  ].every(Boolean);
}

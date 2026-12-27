import type {
  CardPackState,
  FavoriteEntry,
  FavoriteMap,
  Flashcard,
  NeutralDirection,
  PackIdByCardId,
  ProgressEntry,
  ProgressMap,
  ProgressStatus,
  RecallOutcome,
  StudyDay,
} from "../types";
import {
  canonicalProgressForCards,
  entriesAtResetBoundary,
  entriesSinceReset,
  entriesWithResetBoundary,
  inferOpenPacksForPackStateMigration,
  mergeCloudEntries,
  mergeGuestOpenPacks,
  mergeLocalEntries,
  mergePackStates,
  nextClientTimestamp,
  nextRecallStats,
  nextReviewStage,
  unitKey,
} from "./study";

/**
 * What a learner has studied and what their account has not received yet, with
 * every rule for changing it: answering, joining an account, and taking in what
 * other devices did. Each step returns the state after it. Storage, Firebase
 * and timing belong to `useProgressSync`.
 */
export interface LearnerState {
  readonly progress: Synced<ProgressEntry>;
  readonly favorites: Synced<FavoriteEntry>;
  /** Also holds the Reset Boundary, which every entry has to carry. */
  readonly packs: CardPackState;
  readonly unsentPacks: CardPackState | null;
}

/** The entries of one kind. A guest's `unsent` means nothing and is not kept. */
export interface Synced<Entry> {
  readonly entries: Record<string, Entry>;
  readonly unsent: Record<string, Entry>;
}

type Entry = ProgressEntry | FavoriteEntry | StudyDay;
type Entries<T> = Record<string, T>;

/** The cards and packs that this version of the site has. */
export interface Catalog {
  cards: Flashcard[];
  orderedPackIds: string[];
  packIdByCardId: PackIdByCardId;
}

/** A learner as saved on this device; the packs are missing from before there were any. */
export type SavedLearner = Omit<LearnerState, "packs"> & { readonly packs: CardPackState | null };

/** In place of a guest whose study does not join the account. */
export const NO_GUEST: SavedLearner = {
  progress: { entries: {}, unsent: {} },
  favorites: { entries: {}, unsent: {} },
  packs: null,
  unsentPacks: null,
};

/** Whether there is anything to lose, or was at `before`. */
export function hasStudied({ progress, favorites }: Pick<LearnerState, "progress" | "favorites">, before = Infinity): boolean {
  return Object.values(progress.entries).some((entry) => entry.clientUpdatedAt < before) ||
    Object.values(favorites.entries).some((entry) => entry.favorite && entry.clientUpdatedAt < before);
}

/** A guest with nothing studied, or one who just started over at `resetAt`. */
export function freshLearner(firstPackId: string, resetAt?: number): LearnerState {
  return resetLearner({
    openPackIds: [firstPackId],
    clientUpdatedAt: resetAt ?? Date.now(),
    serverUpdatedAt: null,
    resetAt: resetAt ?? 0,
    schemaVersion: 1,
  });
}

/** Right after an Account Reset, which leaves only `packs`. */
export function resetLearner(packs: CardPackState): LearnerState {
  const nothing = { entries: {}, unsent: {} };
  return { progress: nothing, favorites: nothing, packs, unsentPacks: null };
}

export function openGuest(saved: SavedLearner, catalog: Catalog): LearnerState {
  return { ...saved, packs: saved.packs ?? inferredPacks(catalog, saved.progress.entries, saved.favorites.entries) };
}

// MARK: Studying

export function recordAnswer(
  state: LearnerState,
  { cardId, direction, status, outcome }: {
    cardId: string; direction: NeutralDirection; status: ProgressStatus; outcome?: RecallOutcome;
  },
  now: number = Date.now(),
): LearnerState {
  const key = unitKey(cardId, direction);
  const previous = state.progress.entries[key];
  const reviewStage = nextReviewStage(previous, status, now);
  const { lapses, streak } = nextRecallStats(previous, outcome);
  return {
    ...state,
    progress: withEntry(state.progress, key, {
      cardId, direction, status,
      clientUpdatedAt: nextClientTimestamp(previous, now),
      serverUpdatedAt: null,
      resetAt: state.packs.resetAt,
      schemaVersion: 2,
      // Zero is left out: the database rules refuse it.
      ...(reviewStage ? { reviewStage } : {}),
      ...(lapses ? { lapses } : {}),
      ...(streak ? { streak } : {}),
    }),
  };
}

export function starCard(
  state: LearnerState, cardId: string, favorite: boolean, now: number = Date.now(),
): LearnerState {
  return {
    ...state,
    favorites: withEntry(state.favorites, cardId, {
      cardId, favorite,
      clientUpdatedAt: nextClientTimestamp(state.favorites.entries[cardId], now),
      serverUpdatedAt: null,
      resetAt: state.packs.resetAt,
      schemaVersion: 2,
    }),
  };
}

export function openPack(state: LearnerState, packId: string, now: number = Date.now()): LearnerState {
  if (state.packs.openPackIds.includes(packId)) return state;
  const packs: CardPackState = {
    ...state.packs,
    openPackIds: [...state.packs.openPackIds, packId].sort(),
    clientUpdatedAt: nextClientTimestamp(state.packs, now),
    serverUpdatedAt: null,
  };
  return { ...state, packs, unsentPacks: packs };
}

function withEntry<T>({ entries, unsent }: Synced<T>, key: string, entry: T): Synced<T> {
  return { entries: { ...entries, [key]: entry }, unsent: { ...unsent, [key]: entry } };
}

// MARK: Accounts

/**
 * A guest signs in: what this device knows of the account, joined by what the
 * guest studied. `guestPackIds` are the packs the guest had open, which stay
 * open even if the account turns out to have been reset.
 */
export function joinAccount(
  guest: SavedLearner,
  account: SavedLearner,
  catalog: Catalog,
  now: number = Date.now(),
): { state: LearnerState; guestPackIds: string[] } {
  const inferredFromGuest = inferredPacks(catalog, guest.progress.entries, guest.favorites.entries, now).openPackIds;
  const known = [account.packs, account.unsentPacks].reduce<CardPackState>(
    (merged, packs) => (packs ? mergePackStates(merged, packs) : merged),
    inferredPacks(
      catalog,
      mergeLocalEntries(account.progress.entries, account.progress.unsent),
      mergeLocalEntries(account.favorites.entries, account.favorites.unsent),
      now,
    ),
  );
  const packs = mergeGuestOpenPacks(catalog.orderedPackIds, known, guest.packs, inferredFromGuest);
  const join = <T extends Entry>(own: Synced<T>, guests: Entries<T>): Synced<T> => ({
    entries: entriesSinceReset(mergeLocalEntries(guests, own.entries, own.unsent), packs.resetAt),
    unsent: entriesSinceReset(mergeLocalEntries(own.unsent, guests), packs.resetAt),
  });
  return {
    state: prepareToSend({
      progress: join(account.progress, guest.progress.entries),
      favorites: join(account.favorites, guest.favorites.entries),
      packs,
      unsentPacks: packs,
    }, catalog),
    guestPackIds: catalog.orderedPackIds.filter(
      (packId) => guest.packs?.openPackIds.includes(packId) || inferredFromGuest.includes(packId),
    ),
  };
}

/** `acknowledged` means the server itself sent this, with nothing of ours still on the way to it. */
export function receiveProgress(
  state: LearnerState, cloud: ProgressMap, acknowledged: boolean, { cards }: Catalog,
): LearnerState {
  return {
    ...state,
    progress: receiveEntries(state.progress, cloud, state.packs.resetAt, acknowledged, (entries) =>
      canonicalProgressForCards(cards, entries)),
  };
}

export function receiveFavorites(state: LearnerState, cloud: FavoriteMap, acknowledged: boolean): LearnerState {
  return { ...state, favorites: receiveEntries(state.favorites, cloud, state.packs.resetAt, acknowledged) };
}

/** `cloud` is null when the account has no packs yet. */
export function receivePacks(
  state: LearnerState, cloud: CardPackState | null, acknowledged: boolean, startingOver = false,
): LearnerState {
  const own = state.unsentPacks ?? state.packs;
  const merged = cloud ? mergePackStates(own, cloud) : own;
  const next = adoptPacks(state, merged, startingOver);
  if (!acknowledged) return next;
  return { ...next, unsentPacks: cloud && samePacks(merged, cloud) ? null : merged };
}

/** The account now holds `merged`, its packs joined by the ones in `sent`. */
export function packsSent(
  state: LearnerState, sent: CardPackState, merged: CardPackState, startingOver = false,
): LearnerState {
  const next = adoptPacks(state, merged, startingOver);
  // Packs opened while it was sending still have to go.
  return next.unsentPacks && samePacks(next.unsentPacks, sent) ? { ...next, unsentPacks: null } : next;
}

/** Leaves in `unsent` exactly what the database rules accept. */
export function prepareToSend(state: LearnerState, { cards }: Catalog): LearnerState {
  const { resetAt } = state.packs;
  return {
    ...state,
    progress: {
      ...state.progress,
      unsent: sendable(canonicalProgressForCards(cards, state.progress.unsent), resetAt),
    },
    favorites: { ...state.favorites, unsent: sendable(state.favorites.unsent, resetAt) },
  };
}

export function entriesSent(
  state: LearnerState, sent: { progress: ProgressMap; favorites: FavoriteMap },
): LearnerState {
  return {
    ...state,
    progress: { ...state.progress, unsent: withoutSent(state.progress.unsent, sent.progress) },
    favorites: { ...state.favorites, unsent: withoutSent(state.favorites.unsent, sent.favorites) },
  };
}

export function hasUnsent(state: Pick<LearnerState, "progress" | "favorites" | "unsentPacks">): boolean {
  return !isEmpty(state.progress.unsent) || !isEmpty(state.favorites.unsent) || state.unsentPacks !== null;
}

// MARK: The rules for entries of any kind

/**
 * Takes in the account's entries. The newer of two wins; what is newer here is
 * left in `unsent` once the server has said what it has. `canonical` renames
 * entries saved under names from earlier versions.
 */
export function receiveEntries<T extends Entry>(
  { entries, unsent }: Synced<T>,
  cloud: Entries<T>,
  resetAt: number,
  acknowledged: boolean,
  canonical: (entries: Entries<T>) => Entries<T> = (same) => same,
): Synced<T> {
  const local = mergeLocalEntries(entries, unsent);
  const current = entriesAtResetBoundary(cloud, resetAt);
  const { merged, localWinners } = mergeCloudEntries(canonical(local), canonical(current));
  return {
    entries: mergeLocalEntries(local, current, merged),
    unsent: acknowledged
      ? sendable(canonical(mergeLocalEntries(withoutAcknowledged(unsent, canonical(current)), localWinners)), resetAt)
      : unsent,
  };
}

/** What still has to be sent. Anything changed while it was sending does. */
export function withoutSent<T extends Entry>(unsent: Entries<T>, sent: Entries<T>): Entries<T> {
  return filter(unsent, (entry, key) => sent[key]?.clientUpdatedAt !== entry.clientUpdatedAt);
}

function withoutAcknowledged<T extends Entry>(unsent: Entries<T>, cloud: Entries<T>): Entries<T> {
  return filter(unsent, (entry, key) => !cloud[key] || cloud[key].clientUpdatedAt < entry.clientUpdatedAt);
}

/**
 * Takes over `packs`. A newer Reset Boundary drops what was studied before it,
 * and on the device that is `startingOver` everything: a fast clock could date
 * its answers after the reset.
 */
function adoptPacks(state: LearnerState, incoming: CardPackState, startingOver: boolean): LearnerState {
  const packs = mergePackStates(state.packs, incoming);
  const { resetAt } = packs;
  if (resetAt <= state.packs.resetAt) return { ...state, packs };
  const keep = <T extends Entry>({ entries, unsent }: Synced<T>): Synced<T> => startingOver
    ? { entries: entriesAtResetBoundary(entries, resetAt), unsent: entriesAtResetBoundary(unsent, resetAt) }
    : { entries: entriesSinceReset(entries, resetAt), unsent: entriesSinceReset(unsent, resetAt) };
  return { ...state, packs, progress: keep(state.progress), favorites: keep(state.favorites) };
}

function inferredPacks(
  { orderedPackIds, packIdByCardId }: Catalog, progress: ProgressMap, favorites: FavoriteMap, now = Date.now(),
): CardPackState {
  return {
    openPackIds: inferOpenPacksForPackStateMigration(orderedPackIds, packIdByCardId, progress, favorites),
    clientUpdatedAt: now,
    serverUpdatedAt: null,
    resetAt: 0,
    schemaVersion: 1,
  };
}

function samePacks(left: CardPackState, right: CardPackState): boolean {
  return left.resetAt === right.resetAt &&
    left.clientUpdatedAt === right.clientUpdatedAt &&
    left.openPackIds.length === right.openPackIds.length &&
    left.openPackIds.every((packId) => right.openPackIds.includes(packId));
}

const isEmpty = (entries: object) => Object.keys(entries).length === 0;
const filter = <T>(entries: Entries<T>, keep: (entry: T, key: string) => boolean): Entries<T> =>
  Object.fromEntries(Object.entries(entries).filter(([key, entry]) => keep(entry, key)));

const sendable = <T extends Entry>(entries: Entries<T>, resetAt: number) =>
  entriesWithResetBoundary(entriesAtResetBoundary(entries, resetAt), resetAt);

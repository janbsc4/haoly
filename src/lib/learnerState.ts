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
  StudyDayMap,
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
  MASTERY_DAYS,
  mergePackStates,
  nextClientTimestamp,
  nextRecallDays,
  nextRecallStats,
  nextReviewStage,
  unitKey,
} from "./study";
import { localDay, recordAnswer as recordInStudyDay } from "./studyDays";

/**
 * What a learner has studied and what their account has not received yet, with
 * every rule for changing it: answering, joining an account, and taking in what
 * other devices did. Each step returns the state after it. Storage, Firebase
 * and timing belong to `SyncEngine` and `LearnerModel`.
 */
export interface LearnerState {
  readonly progress: Synced<ProgressEntry>;
  readonly favorites: Synced<FavoriteEntry>;
  /** What the stats screen shows of the past. */
  readonly studyDays: Synced<StudyDay>;
  /** Also holds the Reset Boundary, which every entry has to carry. */
  readonly packs: CardPackState;
  readonly unsentPacks: CardPackState | null;
}

/** The entries of one kind. A guest's `unsent` means nothing and is not kept. */
export interface Synced<Entry> {
  readonly entries: Record<string, Entry>;
  readonly unsent: Record<string, Entry>;
  /**
   * The newest server time these entries were read up to, so that the next visit
   * only asks for what changed since. Without it everything has to be read. It is
   * saved together with the entries, because it says nothing about any others.
   */
  readonly cursor?: number;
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
  studyDays: { entries: {}, unsent: {} },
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
  return { progress: nothing, favorites: nothing, studyDays: nothing, packs, unsentPacks: null };
}

export function openGuest(saved: SavedLearner, catalog: Catalog): LearnerState {
  return { ...saved, packs: saved.packs ?? inferredPacks(catalog, saved.progress.entries, saved.favorites.entries) };
}

// MARK: Studying

export interface Answer {
  cardId: string;
  direction: NeutralDirection;
  status: ProgressStatus;
  outcome?: RecallOutcome;
}

/** `source` is the name this browser signs its Study Days with. */
export function recordAnswer(
  state: LearnerState,
  { cardId, direction, status, outcome }: Answer,
  { cards }: Pick<Catalog, "cards">,
  source: string,
  now: number = Date.now(),
): LearnerState {
  const key = unitKey(cardId, direction);
  const previous = state.progress.entries[key];
  const reviewStage = nextReviewStage(previous, status, now);
  const { lapses, streak } = nextRecallStats(previous, outcome);
  const today = localDay(now);
  // The rules refuse as many as mastery takes, which midnight could bring about here.
  const recallDays = status === "learning"
    ? nextRecallDays(previous, outcome, today).slice(1 - MASTERY_DAYS)
    : [];
  const { resetAt } = state.packs;
  const progress = withEntries(state.progress, {
    [key]: {
      cardId, direction, status,
      clientUpdatedAt: nextClientTimestamp(previous, now),
      serverUpdatedAt: null,
      resetAt,
      schemaVersion: 2,
      // Zero is left out: the database rules refuse it.
      ...(reviewStage ? { reviewStage } : {}),
      ...(lapses ? { lapses } : {}),
      ...(streak ? { streak } : {}),
      ...(recallDays.length > 0 ? { recallDays } : {}),
    },
  });
  const days = recordInStudyDay(state.studyDays.entries, {
    before: canonicalProgressForCards(cards, state.progress.entries),
    after: canonicalProgressForCards(cards, progress.entries),
    outcome, source, today, now, resetAt,
  });
  return { ...state, progress, studyDays: withEntries(state.studyDays, days) };
}

export function starCard(
  state: LearnerState, cardId: string, favorite: boolean, now: number = Date.now(),
): LearnerState {
  return {
    ...state,
    favorites: withEntries(state.favorites, {
      [cardId]: {
        cardId, favorite,
        clientUpdatedAt: nextClientTimestamp(state.favorites.entries[cardId], now),
        serverUpdatedAt: null,
        resetAt: state.packs.resetAt,
        schemaVersion: 2,
      },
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

function withEntries<T>(synced: Synced<T>, changed: Entries<T>): Synced<T> {
  return {
    ...synced,
    entries: { ...synced.entries, ...changed },
    unsent: { ...synced.unsent, ...changed },
  };
}

// MARK: Accounts

/** What a guest brought into an account that has not said yet when it was last reset. */
export interface Brought {
  /** The packs the guest had open, which stay open. */
  readonly packIds: string[];
  /** The Study Days that stay if they are from after the reset. */
  readonly dayKeys: ReadonlySet<string>;
}

/** A guest signs in: what this device knows of the account, joined by what the guest studied. */
export function joinAccount(
  guest: SavedLearner,
  account: SavedLearner,
  catalog: Catalog,
  now: number = Date.now(),
): { state: LearnerState; brought: Brought } {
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
  const { resetAt } = packs;
  const join = <T extends Entry>(own: Synced<T>, guests: Entries<T>): Synced<T> => ({
    entries: entriesSinceReset(mergeLocalEntries(guests, own.entries, own.unsent), resetAt),
    unsent: entriesSinceReset(mergeLocalEntries(own.unsent, guests), resetAt),
    ...cursorAt(own, resetAt),
  });
  const guestDays = entriesSinceReset(guest.studyDays.entries, resetAt);
  // The account's own days are not split at a reset, see `adoptPacks`.
  const ownDays: Synced<StudyDay> = {
    entries: entriesAtResetBoundary(account.studyDays.entries, resetAt),
    unsent: entriesAtResetBoundary(account.studyDays.unsent, resetAt),
    ...cursorAt(account.studyDays, resetAt),
  };
  return {
    state: prepareToSend({
      progress: join(account.progress, guest.progress.entries),
      favorites: join(account.favorites, guest.favorites.entries),
      studyDays: join(ownDays, guestDays),
      packs,
      unsentPacks: packs,
    }, catalog),
    brought: {
      packIds: catalog.orderedPackIds.filter(
        (packId) => guest.packs?.openPackIds.includes(packId) || inferredFromGuest.includes(packId),
      ),
      dayKeys: new Set(Object.keys(guestDays)),
    },
  };
}

/**
 * The cursor of what is saved, if that is all from this side of the reset. Tabs can
 * leave entries and packs that disagree, and then everything has to be read again.
 */
function cursorAt<T extends Entry>({ entries, cursor }: Synced<T>, resetAt: number): Pick<Synced<T>, "cursor"> {
  return cursor && Object.values(entries).every((entry) => (entry.resetAt ?? 0) === resetAt) ? { cursor } : {};
}

/**
 * `acknowledged` means the server itself sent this, with nothing of ours still on the
 * way to it. `cloud` is all the account has from the server time `since` on.
 */
export function receiveProgress(
  state: LearnerState, cloud: ProgressMap, acknowledged: boolean, { cards }: Pick<Catalog, "cards">, since = 0,
): LearnerState {
  return {
    ...state,
    progress: receiveEntries(state.progress, cloud, state.packs.resetAt, acknowledged, since, (entries) =>
      canonicalProgressForCards(cards, entries)),
  };
}

export function receiveFavorites(
  state: LearnerState, cloud: FavoriteMap, acknowledged: boolean, since = 0,
): LearnerState {
  return { ...state, favorites: receiveEntries(state.favorites, cloud, state.packs.resetAt, acknowledged, since) };
}

export function receiveStudyDays(
  state: LearnerState, cloud: StudyDayMap, acknowledged: boolean, since = 0,
): LearnerState {
  return { ...state, studyDays: receiveEntries(state.studyDays, cloud, state.packs.resetAt, acknowledged, since) };
}

/** What matters when packs bring a newer Reset Boundary. */
interface ResetContext {
  /** This device is the one that resets. */
  startingOver?: boolean;
  /** The Study Days a guest brought, who never took part in what was reset. */
  broughtDays?: ReadonlySet<string>;
}

/** `cloud` is null when the account has no packs yet. */
export function receivePacks(
  state: LearnerState, cloud: CardPackState | null, acknowledged: boolean, context: ResetContext = {},
): LearnerState {
  const own = state.unsentPacks ?? state.packs;
  const merged = cloud ? mergePackStates(own, cloud) : own;
  const next = adoptPacks(state, merged, context);
  if (!acknowledged) return next;
  return { ...next, unsentPacks: cloud && samePacks(merged, cloud) ? null : merged };
}

/** The account now holds `merged`, its packs joined by the ones in `sent`. */
export function packsSent(
  state: LearnerState, sent: CardPackState, merged: CardPackState, context: ResetContext = {},
): LearnerState {
  const next = adoptPacks(state, merged, context);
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
    studyDays: { ...state.studyDays, unsent: sendable(state.studyDays.unsent, resetAt) },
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

export function studyDaysSent(state: LearnerState, sent: StudyDayMap): LearnerState {
  return { ...state, studyDays: { ...state.studyDays, unsent: withoutSent(state.studyDays.unsent, sent) } };
}

/** Study Days do not count: they go up a little later, and the learner need not wait for them. */
export function hasUnsent(state: Pick<LearnerState, "progress" | "favorites" | "unsentPacks">): boolean {
  return !isEmpty(state.progress.unsent) || !isEmpty(state.favorites.unsent) || state.unsentPacks !== null;
}

// MARK: The rules for entries of any kind

/**
 * Takes in the account's entries. The newer of two wins; what is newer here, or
 * should be in `cloud` and is not, is left in `unsent` once the server has said
 * what it has. `canonical` renames entries saved under names from earlier versions.
 */
function receiveEntries<T extends Entry>(
  { entries, unsent, cursor }: Synced<T>,
  cloud: Entries<T>,
  resetAt: number,
  acknowledged: boolean,
  since: number,
  canonical: (entries: Entries<T>) => Entries<T> = (same) => same,
): Synced<T> {
  const local = mergeLocalEntries(entries, unsent);
  const current = entriesAtResetBoundary(cloud, resetAt);
  const known = canonical(current);
  const { merged, localWinners } = mergeCloudEntries(canonical(local), known);
  const next = { entries: mergeLocalEntries(local, current, merged) };
  if (!acknowledged) return { ...next, unsent, ...(cursor ? { cursor } : {}) };
  // The account got what is older than `since` before, so it says nothing that `cloud` lacks it.
  const missing = filter(localWinners, (entry, key) =>
    known[key] !== undefined || entry.serverUpdatedAt === null || entry.serverUpdatedAt >= since);
  // Entries from beyond a reset not known here yet are left out above, so they must not count.
  const readUpTo = Object.values(current).reduce((time, entry) => Math.max(time, entry.serverUpdatedAt ?? 0), cursor ?? 0);
  return {
    ...next,
    unsent: sendable(canonical(mergeLocalEntries(withoutAcknowledged(unsent, known), missing)), resetAt),
    ...(readUpTo ? { cursor: readUpTo } : {}),
  };
}

/** What still has to be sent. Anything changed while it was sending does. */
function withoutSent<T extends Entry>(unsent: Entries<T>, sent: Entries<T>): Entries<T> {
  return filter(unsent, (entry, key) => sent[key]?.clientUpdatedAt !== entry.clientUpdatedAt);
}

function withoutAcknowledged<T extends Entry>(unsent: Entries<T>, cloud: Entries<T>): Entries<T> {
  return filter(unsent, (entry, key) => !cloud[key] || cloud[key].clientUpdatedAt < entry.clientUpdatedAt);
}

/**
 * Takes over `packs`. A newer Reset Boundary drops what was studied before it,
 * and on the device that is `startingOver` everything: a fast clock could date
 * its answers after the reset. The account keeps nothing from before the reset,
 * so all that stays here has to be sent again.
 */
function adoptPacks(
  state: LearnerState, incoming: CardPackState, { startingOver = false, broughtDays }: ResetContext,
): LearnerState {
  const packs = mergePackStates(state.packs, incoming);
  const { resetAt } = packs;
  if (resetAt <= state.packs.resetAt) return { ...state, packs };
  const sinceReset = startingOver ? entriesAtResetBoundary : entriesSinceReset;
  const keep = <T extends Entry>({ entries, unsent, cursor }: Synced<T>): Synced<T> => {
    const kept = sinceReset(mergeLocalEntries(entries, unsent), resetAt);
    return { entries: kept, unsent: kept, ...(cursor ? { cursor } : {}) };
  };
  // A day's counts cannot be split at the moment of a reset, so the account's own days go.
  const whole = (days: StudyDayMap) =>
    filter(days, (day, key) => day.resetAt === resetAt || broughtDays?.has(key) === true);
  const { entries, unsent } = state.studyDays;
  return {
    ...state,
    packs,
    progress: keep(state.progress),
    favorites: keep(state.favorites),
    studyDays: keep({ ...state.studyDays, entries: whole(entries), unsent: whole(unsent) }),
  };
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

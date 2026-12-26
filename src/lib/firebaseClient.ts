import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  waitForPendingWrites,
  writeBatch,
  type Firestore,
  type WriteBatch,
  type DocumentSnapshot,
  type QuerySnapshot,
  type Unsubscribe,
} from "firebase/firestore";

import type {
  CardPackState,
  FavoriteEntry,
  FavoriteMap,
  ProgressEntry,
  ProgressMap,
  PackIdByCardId,
  StudyDay,
  StudyDayMap,
  StudyDirection,
} from "../types";
import { parseStudyDays } from "./localStudyDays";
import { firebaseApp, firebaseEmulatorsEnabled } from "./firebaseAuth";
import {
  mergePackStatesWithGuest,
  inferOpenPacksForPackStateMigration,
  progressDocumentId,
  unitKey,
} from "./study";

let cachedDb: Firestore | null = null;

// Firestore is most of the Firebase bundle, so it lives apart from auth and
// loads only once a signed-in learner's study state needs to sync.
function firestore(): Firestore | null {
  if (cachedDb) return cachedDb;
  const app = firebaseApp();
  if (!app) return null;
  cachedDb = initializeFirestore(app, { localCache: memoryLocalCache() });
  if (firebaseEmulatorsEnabled) connectFirestoreEmulator(cachedDb, "127.0.0.1", 8080);
  return cachedDb;
}

function progressCollection(db: Firestore, uid: string) {
  return collection(db, "users", uid, "progress");
}

function progressDoc(db: Firestore, uid: string, entry: ProgressEntry) {
  return doc(
    db,
    "users",
    uid,
    "progress",
    progressDocumentId(entry.cardId, entry.direction),
  );
}

function favoritesCollection(db: Firestore, uid: string) {
  return collection(db, "users", uid, "favorites");
}

function favoriteDoc(db: Firestore, uid: string, entry: FavoriteEntry) {
  return doc(db, "users", uid, "favorites", entry.cardId);
}

function studyDaysCollection(db: Firestore, uid: string) {
  return collection(db, "users", uid, "studyDays");
}

function cardPackStateDoc(db: Firestore, uid: string) {
  return doc(db, "users", uid, "state", "cardPacks");
}

// Written when an account is deleted. Security rules use it to refuse study
// writes from devices that were signed in before the deletion.
function deletionMarkerDoc(db: Firestore, uid: string) {
  return doc(db, "users", uid, "state", "deletion");
}

const WRITABLE_DIRECTIONS = new Set([
  "hanzi-meaning",
  "meaning-hanzi",
  "concept",
]);

function firestoreData(entry: ProgressEntry) {
  if (!WRITABLE_DIRECTIONS.has(entry.direction)) {
    throw new Error(`No se puede escribir la dirección heredada: ${entry.direction}`);
  }
  const data = {
    cardId: entry.cardId,
    direction: entry.direction,
    status: entry.status,
    clientUpdatedAt: Timestamp.fromMillis(entry.clientUpdatedAt),
    serverUpdatedAt: serverTimestamp(),
    schemaVersion: entry.schemaVersion,
    // Stage 0 is left out so a first mastery writes the same document as before.
    ...(entry.status === "known" && entry.reviewStage ? { reviewStage: entry.reviewStage } : {}),
    // Counts of 0 are left out too, keeping documents for unrated units unchanged.
    ...(entry.lapses ? { lapses: entry.lapses } : {}),
    ...(entry.streak ? { streak: entry.streak } : {}),
  };
  return entry.schemaVersion === 2
    ? { ...data, resetAt: Timestamp.fromMillis(entry.resetAt ?? 0) }
    : data;
}

function favoriteFirestoreData(entry: FavoriteEntry) {
  const data = {
    cardId: entry.cardId,
    favorite: entry.favorite,
    clientUpdatedAt: Timestamp.fromMillis(entry.clientUpdatedAt),
    serverUpdatedAt: serverTimestamp(),
    schemaVersion: entry.schemaVersion,
  };
  return entry.schemaVersion === 2
    ? { ...data, resetAt: Timestamp.fromMillis(entry.resetAt ?? 0) }
    : data;
}

function cardPackStateFirestoreData(state: CardPackState) {
  return {
    openPackIds: [...new Set(state.openPackIds)].sort(),
    clientUpdatedAt: Timestamp.fromMillis(state.clientUpdatedAt),
    serverUpdatedAt: serverTimestamp(),
    resetAt: Timestamp.fromMillis(state.resetAt),
    schemaVersion: 1,
  };
}

function studyDayFirestoreData(entry: StudyDay) {
  return {
    ...entry,
    clientUpdatedAt: Timestamp.fromMillis(entry.clientUpdatedAt),
    serverUpdatedAt: serverTimestamp(),
    resetAt: Timestamp.fromMillis(entry.resetAt),
  };
}

function timestampMillis(value: unknown): number | null {
  return value instanceof Timestamp ? value.toMillis() : null;
}

const ACCEPTED_DIRECTIONS = new Set([
  "hanzi-es",
  "es-hanzi",
  "hanzi-meaning",
  "meaning-hanzi",
  "concept",
]);

function positiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export function snapshotProgress(snapshot: QuerySnapshot): ProgressMap {
  const progress: ProgressMap = {};
  for (const document of snapshot.docs) {
    const data: Record<string, unknown> = document.data();
    const clientUpdatedAt = timestampMillis(data.clientUpdatedAt);
    if (
      typeof data.cardId !== "string" ||
      typeof data.direction !== "string" ||
      !ACCEPTED_DIRECTIONS.has(data.direction) ||
      (data.status !== "learning" && data.status !== "known") ||
      clientUpdatedAt === null ||
      (data.schemaVersion !== 1 && data.schemaVersion !== 2) ||
      (data.schemaVersion === 2 && timestampMillis(data.resetAt) === null)
    ) {
      continue;
    }

    const entry: ProgressEntry = {
      cardId: data.cardId,
      direction: data.direction as StudyDirection,
      status: data.status,
      clientUpdatedAt,
      serverUpdatedAt: timestampMillis(data.serverUpdatedAt),
      resetAt: data.schemaVersion === 2 ? timestampMillis(data.resetAt) ?? 0 : undefined,
      schemaVersion: data.schemaVersion,
      ...(typeof data.reviewStage === "number" &&
      Number.isInteger(data.reviewStage) &&
      data.reviewStage > 0
        ? { reviewStage: data.reviewStage }
        : {}),
      ...(positiveInt(data.lapses) ? { lapses: data.lapses } : {}),
      ...(positiveInt(data.streak) ? { streak: data.streak } : {}),
    };
    progress[unitKey(entry.cardId, entry.direction)] = entry;
  }
  return progress;
}

export function snapshotFavorites(snapshot: QuerySnapshot): FavoriteMap {
  const favorites: FavoriteMap = {};
  for (const document of snapshot.docs) {
    const data: Record<string, unknown> = document.data();
    const clientUpdatedAt = timestampMillis(data.clientUpdatedAt);
    if (
      typeof data.cardId !== "string" ||
      typeof data.favorite !== "boolean" ||
      clientUpdatedAt === null ||
      (data.schemaVersion !== 1 && data.schemaVersion !== 2) ||
      (data.schemaVersion === 2 && timestampMillis(data.resetAt) === null) ||
      document.id !== data.cardId
    ) {
      continue;
    }

    favorites[data.cardId] = {
      cardId: data.cardId,
      favorite: data.favorite,
      clientUpdatedAt,
      serverUpdatedAt: timestampMillis(data.serverUpdatedAt),
      resetAt: data.schemaVersion === 2 ? timestampMillis(data.resetAt) ?? 0 : undefined,
      schemaVersion: data.schemaVersion,
    };
  }
  return favorites;
}

export function snapshotStudyDays(snapshot: QuerySnapshot): StudyDayMap {
  return parseStudyDays(
    Object.fromEntries(
      snapshot.docs.map((document) => {
        const data: Record<string, unknown> = document.data();
        return [
          document.id,
          {
            ...data,
            clientUpdatedAt: timestampMillis(data.clientUpdatedAt),
            serverUpdatedAt: timestampMillis(data.serverUpdatedAt),
            resetAt: timestampMillis(data.resetAt),
          },
        ];
      }),
    ),
  );
}

export function snapshotCardPackState(
  snapshot: DocumentSnapshot,
): CardPackState | null {
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  const openPackIds = Array.isArray(data.openPackIds)
    ? data.openPackIds.filter((value): value is string => typeof value === "string")
    : [];
  const clientUpdatedAt = timestampMillis(data.clientUpdatedAt);
  const resetAt = timestampMillis(data.resetAt);
  if (
    openPackIds.length === 0 ||
    openPackIds.some((packId) => !/^CP\d{3}$/.test(packId)) ||
    new Set(openPackIds).size !== openPackIds.length ||
    clientUpdatedAt === null ||
    resetAt === null ||
    data.schemaVersion !== 1
  ) {
    return null;
  }
  return {
    openPackIds: [...openPackIds].sort(),
    clientUpdatedAt,
    serverUpdatedAt: timestampMillis(data.serverUpdatedAt),
    resetAt,
    schemaVersion: 1,
  };
}

export function observeCloudProgress(
  uid: string,
  onProgress: (progress: ProgressMap, serverConfirmed: boolean, pending: boolean) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const db = firestore();
  if (!db) return () => undefined;

  return onSnapshot(
    progressCollection(db, uid),
    { includeMetadataChanges: true },
    (snapshot) =>
      onProgress(
        snapshotProgress(snapshot),
        !snapshot.metadata.fromCache,
        snapshot.metadata.hasPendingWrites,
      ),
    onError,
  );
}

export function observeCloudFavorites(
  uid: string,
  onFavorites: (
    favorites: FavoriteMap,
    serverConfirmed: boolean,
    pending: boolean,
  ) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const db = firestore();
  if (!db) return () => undefined;

  return onSnapshot(
    favoritesCollection(db, uid),
    { includeMetadataChanges: true },
    (snapshot) =>
      onFavorites(
        snapshotFavorites(snapshot),
        !snapshot.metadata.fromCache,
        snapshot.metadata.hasPendingWrites,
      ),
    onError,
  );
}

export function observeCloudStudyDays(
  uid: string,
  onDays: (days: StudyDayMap, serverConfirmed: boolean, pending: boolean) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const db = firestore();
  if (!db) return () => undefined;
  return onSnapshot(
    studyDaysCollection(db, uid),
    { includeMetadataChanges: true },
    (snapshot) =>
      onDays(
        snapshotStudyDays(snapshot),
        !snapshot.metadata.fromCache,
        snapshot.metadata.hasPendingWrites,
      ),
    onError,
  );
}

export function observeCloudCardPackState(
  uid: string,
  onState: (state: CardPackState | null, serverConfirmed: boolean, pending: boolean) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const db = firestore();
  if (!db) return () => undefined;
  return onSnapshot(
    cardPackStateDoc(db, uid),
    { includeMetadataChanges: true },
    (snapshot) =>
      onState(
        snapshotCardPackState(snapshot),
        !snapshot.metadata.fromCache,
        snapshot.metadata.hasPendingWrites,
      ),
    onError,
  );
}

export async function mergeCloudCardPackState(
  uid: string,
  localState: CardPackState,
  orderedPackIds: string[],
  packIdByCardId: PackIdByCardId,
  guestPackMerge: { active: boolean; openPackIds: string[] },
): Promise<CardPackState> {
  const db = firestore();
  if (!db) throw new Error("Firebase no está configurado.");
  const reference = cardPackStateDoc(db, uid);
  let candidate = localState;
  const existingState = await getDoc(reference);
  if (!existingState.exists()) {
    const [cloudProgress, cloudFavorites] = await Promise.all([
      getDocs(progressCollection(db, uid)),
      getDocs(favoritesCollection(db, uid)),
    ]);
    const inferred = new Set([
      ...candidate.openPackIds,
      ...inferOpenPacksForPackStateMigration(
        orderedPackIds,
        packIdByCardId,
        snapshotProgress(cloudProgress),
        snapshotFavorites(cloudFavorites),
      ),
    ]);
    candidate = {
      ...candidate,
      openPackIds: orderedPackIds.filter((packId) => inferred.has(packId)),
    };
  }
  const merged = await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(reference);
    const cloudState = snapshotCardPackState(snapshot);
    const next = cloudState
      ? mergePackStatesWithGuest(
          orderedPackIds,
          candidate,
          cloudState,
          guestPackMerge.active ? guestPackMerge.openPackIds : [],
        )
      : candidate;
    transaction.set(reference, cardPackStateFirestoreData(next));
    return next;
  });
  await waitForPendingWrites(db);
  return merged;
}

/**
 * The database rules are deployed by hand, so the site can be ahead of them.
 * Nothing can have been written to a collection they do not know yet, and
 * starting over or deleting an account must work meanwhile.
 */
export async function documentsIfKnown(read: Promise<QuerySnapshot>): Promise<QuerySnapshot["docs"]> {
  try {
    return (await read).docs;
  } catch (error) {
    if ((error as { code?: unknown }).code === "permission-denied") return [];
    throw error;
  }
}

/** The most writes that Firestore takes in one batch. */
const BATCH_LIMIT = 500;

/** Writes any number of items. If a batch fails, those before it stay, so sending all again must be harmless. */
async function commitInBatches<T>(
  db: Firestore,
  items: readonly T[],
  write: (batch: WriteBatch, item: T) => void,
): Promise<void> {
  for (let index = 0; index < items.length; index += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const item of items.slice(index, index + BATCH_LIMIT)) write(batch, item);
    await batch.commit();
  }
}

async function deleteStudyEntries(db: Firestore, uid: string): Promise<void> {
  const [progress, favorites, studyDays] = await Promise.all([
    getDocs(progressCollection(db, uid)),
    getDocs(favoritesCollection(db, uid)),
    documentsIfKnown(getDocs(studyDaysCollection(db, uid))),
  ]);
  await commitInBatches(db, [...progress.docs, ...favorites.docs, ...studyDays], (batch, document) => {
    batch.delete(document.ref);
  });
}

export async function resetCloudStudyState(
  uid: string,
  defaultPackId: string,
): Promise<CardPackState> {
  const db = firestore();
  if (!db) throw new Error("Firebase no está configurado.");
  const reference = cardPackStateDoc(db, uid);
  await setDoc(reference, {
    openPackIds: [defaultPackId],
    clientUpdatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
    resetAt: serverTimestamp(),
    schemaVersion: 1,
  });
  await waitForPendingWrites(db);

  const state = snapshotCardPackState(await getDoc(reference));
  if (!state) throw new Error("El servidor no confirmó el restablecimiento.");

  await deleteStudyEntries(db, uid);
  await waitForPendingWrites(db);
  return state;
}

/**
 * Removes every study document. The marker and the pack state go in one
 * atomic batch: the rules only allow deleting the pack state alongside a
 * marker, and the marker is what locks out devices still holding a token.
 */
export async function deleteCloudStudyData(uid: string): Promise<void> {
  const db = firestore();
  if (!db) throw new Error("Firebase no está configurado.");
  const first = writeBatch(db);
  first.set(deletionMarkerDoc(db, uid), { deletedAt: serverTimestamp() });
  first.delete(cardPackStateDoc(db, uid));
  await first.commit();

  await deleteStudyEntries(db, uid);
  await waitForPendingWrites(db);
}

export async function writeCloudProgressBatch(
  uid: string,
  progress: ProgressMap,
): Promise<void> {
  const db = firestore();
  if (!db) throw new Error("Firebase no está configurado.");
  const entries = Object.values(progress);
  if (entries.length === 0) return;
  await commitInBatches(db, entries, (batch, entry) => {
    batch.set(progressDoc(db, uid, entry), firestoreData(entry));
  });
  await waitForPendingWrites(db);
}

export async function writeCloudFavoritesBatch(
  uid: string,
  favorites: FavoriteMap,
): Promise<void> {
  const db = firestore();
  if (!db) throw new Error("Firebase no está configurado.");
  const entries = Object.values(favorites);
  if (entries.length === 0) return;
  await commitInBatches(db, entries, (batch, entry) => {
    batch.set(favoriteDoc(db, uid, entry), favoriteFirestoreData(entry));
  });
  await waitForPendingWrites(db);
}

export async function writeCloudStudyDaysBatch(uid: string, days: StudyDayMap): Promise<void> {
  const db = firestore();
  if (!db) throw new Error("Firebase no está configurado.");
  await commitInBatches(db, Object.entries(days), (batch, [key, entry]) => {
    batch.set(doc(studyDaysCollection(db, uid), key), studyDayFirestoreData(entry));
  });
  await waitForPendingWrites(db);
}

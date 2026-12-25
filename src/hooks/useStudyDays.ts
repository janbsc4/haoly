import { useCallback, useEffect, useRef, useState } from "react";

import type { Flashcard, ProgressMap, RecallOutcome, StudyDayMap } from "../types";
import type { ProgressSyncFirebaseClient } from "../lib/firebaseLoader";
import { localStudyDays, renewStudyDaysSource, studyDaysSource } from "../lib/localStudyDays";
import {
  canonicalProgressForCards,
  entriesAtResetBoundary,
  entriesWithResetBoundary,
  mergeCloudEntries,
  mergeLocalEntries,
} from "../lib/study";
import { localDay, recordAnswer } from "../lib/studyDays";

/** Answers come seconds apart and all change the same record, so a few go up together. */
export const SEND_DELAY_MS = 5000;

interface UseStudyDaysOptions {
  cards: Flashcard[];
  uid: string | null;
  /** Null until the open packs, which hold the reset boundary, have loaded. */
  resetAt: number | null;
  /** The rest of the study state has reached the account; its rules depend on the open packs. */
  synced: boolean;
  /** Changes when a stopped sync starts again for the same learner. */
  restarts: number;
  loadFirebaseClient: () => Promise<ProgressSyncFirebaseClient>;
}

interface StudyDays {
  studyDays: StudyDayMap;
  recordStudyDay: (before: ProgressMap, after: ProgressMap, outcome: RecallOutcome | undefined) => void;
  /** Forgets everything here. Signing out keeps what the account has not received yet. */
  forgetStudyDays: (options?: { keepUnsent?: boolean }) => void;
  /** Neither hears from the account nor sends to it until the learner changes or the sync restarts. */
  stopStudyDaysSync: () => void;
}

function writeOutbox(uid: string, days: StudyDayMap): void {
  if (Object.keys(days).length > 0) localStudyDays.writeOutbox(uid, days);
  else localStudyDays.clearOutbox(uid);
}

/**
 * Keeps the daily records behind the stats screen. They are extra: when they
 * cannot be read or sent, studying and its sync carry on without a word, and
 * the unsent ones are tried again later.
 */
export function useStudyDays({
  cards,
  uid,
  resetAt,
  synced,
  restarts,
  loadFirebaseClient,
}: UseStudyDaysOptions): StudyDays {
  const [studyDays, setStudyDays] = useState<StudyDayMap>({});
  const daysRef = useRef<StudyDayMap>({});
  const timerRef = useRef<number | null>(null);
  const stopRef = useRef<() => void>(() => undefined);
  // Read by callbacks that outlive the render they were made in.
  const latest = useRef({ uid, resetAt, synced, loadFirebaseClient });
  useEffect(() => {
    latest.current = { uid, resetAt, synced, loadFirebaseClient };
  }, [uid, resetAt, synced, loadFirebaseClient]);

  const replace = useCallback((next: StudyDayMap) => {
    daysRef.current = next;
    setStudyDays(next);
  }, []);

  const send = useCallback(async () => {
    const { uid: owner, resetAt: boundary, synced: ready, loadFirebaseClient: load } = latest.current;
    if (!owner || boundary === null || !ready) return;
    const sent = entriesAtResetBoundary(localStudyDays.readOutbox(owner).value, boundary);
    if (Object.keys(sent).length === 0) return;
    try {
      await (await load()).writeCloudStudyDaysBatch(owner, sent);
    } catch {
      return;
    }
    const remaining = Object.entries(localStudyDays.readOutbox(owner).value).filter(
      ([key, entry]) => sent[key]?.clientUpdatedAt !== entry.clientUpdatedAt,
    );
    writeOutbox(owner, Object.fromEntries(remaining));
  }, []);

  const sendSoon = useCallback(() => {
    if (!latest.current.uid || timerRef.current !== null) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void send();
    }, SEND_DELAY_MS);
  }, [send]);

  useEffect(() => {
    if (synced) sendSoon();
  }, [synced, sendSoon]);

  useEffect(() => {
    if (!uid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the new owner's records from storage
      replace(localStudyDays.readGuest().value);
      return undefined;
    }
    const boundary = latest.current.resetAt ?? 0;
    const unsent = mergeLocalEntries(
      localStudyDays.readOutbox(uid).value,
      entriesWithResetBoundary(localStudyDays.readGuest().value, boundary),
    );
    const own = mergeLocalEntries(localStudyDays.readUser(uid).value, unsent);
    replace(own);
    localStudyDays.writeUser(uid, own);
    if (Object.keys(unsent).length > 0 && localStudyDays.writeOutbox(uid, unsent)) localStudyDays.clearGuest();

    let unsubscribe: (() => void) | undefined;
    let left = false;
    latest.current.loadFirebaseClient().then((firebase) => {
      if (left) return;
      unsubscribe = firebase.observeCloudStudyDays(
        uid,
        (cloud, serverConfirmed, pendingWrites) => {
          if (left) return;
          const current = latest.current.resetAt ?? 0;
          const { merged, localWinners } = mergeCloudEntries(
            entriesAtResetBoundary(daysRef.current, current),
            entriesAtResetBoundary(cloud, current),
          );
          replace(merged);
          localStudyDays.writeUser(uid, merged);
          if (!serverConfirmed || pendingWrites) return;
          writeOutbox(uid, localWinners);
          if (Object.keys(localWinners).length > 0) sendSoon();
        },
        () => undefined,
      );
    }).catch(() => undefined);
    const stop = () => {
      if (left) return;
      left = true;
      unsubscribe?.();
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    stopRef.current = stop;
    return stop;
  }, [uid, restarts, replace, sendSoon]);

  // Runs after the effect above, so a new owner's records are already loaded.
  useEffect(() => {
    if (resetAt === null) return;
    const kept = entriesAtResetBoundary(daysRef.current, resetAt);
    if (Object.keys(kept).length === Object.keys(daysRef.current).length) return;
    replace(kept);
    if (uid) {
      localStudyDays.writeUser(uid, kept);
      writeOutbox(uid, entriesAtResetBoundary(localStudyDays.readOutbox(uid).value, resetAt));
    } else {
      localStudyDays.writeGuest(kept);
    }
  }, [resetAt, uid, replace]);

  const recordStudyDay = useCallback(
    (before: ProgressMap, after: ProgressMap, outcome: RecallOutcome | undefined) => {
      const { uid: owner, resetAt: boundary } = latest.current;
      const now = Date.now();
      const changed = recordAnswer(daysRef.current, {
        before: canonicalProgressForCards(cards, before),
        after: canonicalProgressForCards(cards, after),
        outcome,
        source: studyDaysSource(),
        today: localDay(now),
        now,
        resetAt: boundary ?? 0,
      });
      const next = { ...daysRef.current, ...changed };
      replace(next);
      if (!owner) {
        localStudyDays.writeGuest(next);
        return;
      }
      localStudyDays.writeUser(owner, next);
      writeOutbox(owner, { ...localStudyDays.readOutbox(owner).value, ...changed });
      sendSoon();
    },
    [cards, replace, sendSoon],
  );

  const forgetStudyDays = useCallback(
    ({ keepUnsent = false }: { keepUnsent?: boolean } = {}) => {
      const { uid: owner } = latest.current;
      if (owner) {
        localStudyDays.clearUser(owner);
        if (!keepUnsent) localStudyDays.clearOutbox(owner);
      }
      localStudyDays.clearGuest();
      renewStudyDaysSource();
      replace({});
    },
    [replace],
  );

  const stopStudyDaysSync = useCallback(() => stopRef.current(), []);

  return { studyDays, recordStudyDay, forgetStudyDays, stopStudyDaysSync };
}

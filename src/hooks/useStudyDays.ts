import { useCallback, useEffect, useRef, useState } from "react";

import type { Flashcard, ProgressMap, RecallOutcome, StudyDay, StudyDayMap } from "../types";
import type { ProgressSyncFirebaseClient } from "../lib/firebaseLoader";
import { guestDiscardedAt } from "../lib/guestStudy";
import { localStudyDays, renewStudyDaysSource, studyDaysSource } from "../lib/localStudyDays";
import {
  canonicalProgressForCards,
  entriesAtResetBoundary,
  entriesSinceReset,
  entriesWithResetBoundary,
  mergeLocalEntries,
} from "../lib/study";
import { receiveEntries, withoutSent } from "../lib/learnerState";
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
  // Records a guest brought into the account. Until the account has synced, it may
  // turn out that it was reset before they were written.
  const joinedRef = useRef<ReadonlySet<string>>(new Set());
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

  /** What is known now, with what another tab saved: both add to the same record of today. */
  const latestDays = useCallback(
    (owner: string | null) => owner
      ? mergeLocalEntries(daysRef.current, localStudyDays.readUser(owner).value)
      : localStudyDays.readGuest().value,
    [],
  );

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
    writeOutbox(owner, withoutSent(localStudyDays.readOutbox(owner).value, sent));
  }, []);

  const sendSoon = useCallback(() => {
    if (!latest.current.uid || timerRef.current !== null) return;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void send();
    }, SEND_DELAY_MS);
  }, [send]);

  /** Moves a guest's records into the account, unless they may still be discarded. */
  const joinGuest = useCallback((owner: string) => {
    if (guestDiscardedAt() !== null) return;
    const boundary = latest.current.resetAt ?? 0;
    const joined = entriesWithResetBoundary(entriesSinceReset(localStudyDays.readGuest().value, boundary), boundary);
    joinedRef.current = new Set(Object.keys(joined));
    if (joinedRef.current.size === 0) return;
    const unsent = mergeLocalEntries(localStudyDays.readOutbox(owner).value, joined);
    const own = mergeLocalEntries(daysRef.current, unsent);
    replace(own);
    localStudyDays.writeUser(owner, own);
    if (localStudyDays.writeOutbox(owner, unsent)) localStudyDays.clearGuest();
  }, [replace]);

  useEffect(() => {
    if (synced) sendSoon();
  }, [synced, sendSoon]);

  useEffect(() => {
    if (!uid) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the new owner's records from storage
      replace(localStudyDays.readGuest().value);
      return undefined;
    }
    const own = mergeLocalEntries(localStudyDays.readUser(uid).value, localStudyDays.readOutbox(uid).value);
    replace(own);
    localStudyDays.writeUser(uid, own);
    joinGuest(uid);

    let unsubscribe: (() => void) | undefined;
    let left = false;
    latest.current.loadFirebaseClient().then((firebase) => {
      if (left) return;
      unsubscribe = firebase.observeCloudStudyDays(
        uid,
        (cloud, serverConfirmed, pendingWrites) => {
          if (left) return;
          const acknowledged = serverConfirmed && !pendingWrites;
          const { entries, unsent } = receiveEntries(
            { entries: daysRef.current, unsent: localStudyDays.readOutbox(uid).value },
            cloud,
            latest.current.resetAt ?? 0,
            acknowledged,
          );
          replace(entries);
          localStudyDays.writeUser(uid, entries);
          if (!acknowledged) return;
          writeOutbox(uid, unsent);
          if (Object.keys(unsent).length > 0) sendSoon();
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
  }, [uid, restarts, joinGuest, replace, sendSoon]);

  // Runs after the effect above, so a new owner's records are already loaded.
  useEffect(() => {
    if (resetAt === null) return;
    const isCurrent = (entry: StudyDay) => entry.resetAt === resetAt;
    const days = latestDays(uid);
    if (Object.values(days).every(isCurrent)) return;
    // A day's counts cannot be split at the moment of a reset, so the account's own
    // days go; a guest never took part in what was reset.
    const keep = (days: StudyDayMap): StudyDayMap =>
      entriesSinceReset(
        Object.fromEntries(
          Object.entries(days).filter(([key, entry]) => isCurrent(entry) || joinedRef.current.has(key)),
        ),
        resetAt,
      );
    const kept = keep(days);
    replace(kept);
    if (uid) {
      localStudyDays.writeUser(uid, kept);
      writeOutbox(uid, keep(localStudyDays.readOutbox(uid).value));
    } else {
      localStudyDays.writeGuest(kept);
    }
  }, [resetAt, uid, latestDays, replace]);

  // Runs last, so a boundary that arrives together with the first sync still counts.
  useEffect(() => {
    if (!synced) return;
    // The account turned out to have nothing to keep instead of the guest's.
    if (uid) joinGuest(uid);
    joinedRef.current = new Set();
  }, [synced, uid, joinGuest]);

  useEffect(() => {
    const showOtherTab = () => {
      if (!latest.current.uid) replace(localStudyDays.readGuest().value);
    };
    window.addEventListener("storage", showOtherTab);
    return () => window.removeEventListener("storage", showOtherTab);
  }, [replace]);

  const recordStudyDay = useCallback(
    (before: ProgressMap, after: ProgressMap, outcome: RecallOutcome | undefined) => {
      const { uid: owner, resetAt: boundary } = latest.current;
      const now = Date.now();
      const days = latestDays(owner);
      const changed = recordAnswer(days, {
        before: canonicalProgressForCards(cards, before),
        after: canonicalProgressForCards(cards, after),
        outcome,
        source: studyDaysSource(),
        today: localDay(now),
        now,
        resetAt: boundary ?? 0,
      });
      const next = { ...days, ...changed };
      replace(next);
      if (!owner) {
        localStudyDays.writeGuest(next);
        return;
      }
      localStudyDays.writeUser(owner, next);
      writeOutbox(owner, { ...localStudyDays.readOutbox(owner).value, ...changed });
      sendSoon();
    },
    [cards, latestDays, replace, sendSoon],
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

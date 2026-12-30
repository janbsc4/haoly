import type { FavoriteMap, ProgressMap, StudyDayMap } from "../types";
import type { CloudClient } from "./firebaseLoader";
import { forgetGuestDiscarded, guestDiscardedAt } from "./guestStudy";
import {
  entriesSent,
  hasStudied,
  hasUnsent,
  joinAccount,
  NO_GUEST,
  packsSent,
  prepareToSend,
  receiveFavorites,
  receivePacks,
  receiveProgress,
  receiveStudyDays,
  resetLearner,
  studyDaysSent,
  type Brought,
  type Catalog,
  type LearnerState,
  type SavedLearner,
} from "./learnerState";
import { localLearnerState } from "./localLearnerState";

export type SyncStatus = "syncing" | "synced" | "offline" | "error";

/** Whoever shows the study state that is being synced. */
export interface StudyOwner {
  readonly state: LearnerState | null;
  showState: (state: LearnerState) => void;
  showSyncStatus: (status: SyncStatus) => void;
  /** Whether what was studied got to the account. What did not is tried again later. */
  sendingEnded: (sent: boolean) => void;
  storageFailed: () => void;
}

/** Answers come seconds apart and all change the same Study Day, so a few go up together. */
export const STUDY_DAYS_DELAY_MS = 5000;

/** A write can become visible a moment after a later one, so the last minute is always read again. */
export const READ_AGAIN_MS = 60_000;

type EntryKind = "progress" | "favorites" | "studyDays";

function failure(): SyncStatus {
  return typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "error";
}

/**
 * Keeps a signed-in learner's study state and their other devices' in step, from
 * signing in until `stop`. The rules for joining the two are in `learnerState.ts`.
 *
 * Study Days are extra: when they cannot be read or sent, everything else carries
 * on without a word, and the unsent ones are tried again later.
 */
export class SyncEngine {
  private stopped = false;
  private sending = false;
  private status: SyncStatus = "syncing";
  private readonly unsubscribes: Array<() => void> = [];
  /** What the server itself has told of the account since signing in. */
  private readonly heard = new Set<"progress" | "favorites" | "packs">();
  /** Until the account has synced, it may turn out that it was reset before a guest joined. */
  private brought: Brought = { packIds: [], dayKeys: new Set() };
  private joinPacks = false;
  /**
   * Set while this device resets the account: nothing studied on it may stay,
   * not even answers that a fast clock dates after the reset.
   */
  private startingOver = false;
  private sendingStudyDays = false;
  private studyDaysTimer: ReturnType<typeof setTimeout> | null = null;
  /**
   * Takes in the latest entries of each kind again. They can arrive before the
   * Reset Boundary they belong to, and are ignored until it is known.
   */
  private readonly replays = new Map<EntryKind, () => void>();

  constructor(
    private readonly uid: string,
    private readonly cloud: CloudClient,
    private readonly catalog: Catalog,
    private readonly owner: StudyOwner,
  ) {}

  start(): void {
    this.join(guestDiscardedAt() === null ? localLearnerState.readGuest() : NO_GUEST);
    this.listen();
    void this.send();
  }

  /** Neither hears from the account nor changes anything here from now on. */
  stop(): void {
    this.stopped = true;
    for (const unsubscribe of this.unsubscribes.splice(0)) unsubscribe();
    if (this.studyDaysTimer !== null) clearTimeout(this.studyDaysTimer);
  }

  /** Something the learner did, which the account has to hear about. */
  study(step: (state: LearnerState) => LearnerState): void {
    this.change(step);
    this.setStatus("syncing");
    void this.send();
    this.sendStudyDaysSoon();
  }

  /** Starts over on every device. Needs a connection, so that nothing comes back later. */
  async startOver(firstPackId: string): Promise<boolean> {
    this.joinPacks = false;
    this.startingOver = true;
    try {
      const packs = await this.cloud.resetCloudStudyState(this.uid, firstPackId);
      if (this.stopped) return false;
      localLearnerState.clearGuest();
      this.change(() => resetLearner(packs));
      for (const kind of ["progress", "favorites", "packs"] as const) this.heard.add(kind);
      this.setStatus("synced");
      return true;
    } finally {
      this.startingOver = false;
    }
  }

  // MARK: The state

  /** The latest state, with what this or another tab has not sent yet. */
  private get state(): LearnerState {
    const { state } = this.owner;
    if (!state) throw new Error("Nobody is studying.");
    return localLearnerState.withUnsent(this.uid, state);
  }

  /** Takes the learner one step further, on screen and in this browser's storage. */
  private change(step: (state: LearnerState) => LearnerState): void {
    const before = this.state;
    const next = step(before);
    this.owner.showState(next);
    if (!localLearnerState.writeAccount(this.uid, next, before)) this.owner.storageFailed();
    if (next.packs.resetAt > before.packs.resetAt) for (const replay of [...this.replays.values()]) replay();
  }

  private join(guest: SavedLearner): void {
    const { state, brought } = joinAccount(guest, localLearnerState.readAccount(this.uid), this.catalog);
    this.brought = brought;
    this.joinPacks = true;
    this.owner.showState(state);
    if (!localLearnerState.writeAccount(this.uid, state)) this.owner.storageFailed();
    this.setStatus("syncing");
  }

  private get resetContext() {
    return { startingOver: this.startingOver, broughtDays: this.brought.dayKeys };
  }

  // MARK: Hearing from the account

  private listen(): void {
    const failed = () => this.setStatus(failure());
    this.unsubscribes.push(
      this.listenTo<ProgressMap>("progress", this.cloud.observeCloudProgress, failed, (state, cloud, confirmed, since) =>
        receiveProgress(state, cloud, confirmed, this.catalog, since)),
      this.listenTo<FavoriteMap>("favorites", this.cloud.observeCloudFavorites, failed, receiveFavorites),
      this.listenTo<StudyDayMap>("studyDays", this.cloud.observeCloudStudyDays, () => undefined, receiveStudyDays),
      this.cloud.observeCloudCardPackState(
        this.uid,
        (cloud, serverConfirmed, pendingWrites) => {
          if (this.stopped) return;
          const confirmed = serverConfirmed && !pendingWrites;
          this.change((state) => receivePacks(state, cloud, confirmed, this.resetContext));
          if (confirmed) this.confirm("packs");
        },
        () => this.setStatus("error"),
      ),
    );
  }

  /** Follows one kind of entry, reading only what changed since this browser last heard of it. */
  private listenTo<Entries>(
    kind: EntryKind,
    observe: (
      uid: string,
      onEntries: (cloud: Entries, serverConfirmed: boolean, pendingWrites: boolean) => void,
      onError: () => void,
      since: number,
    ) => () => void,
    onError: () => void,
    receive: (state: LearnerState, cloud: Entries, confirmed: boolean, since: number) => LearnerState,
  ): () => void {
    const since = Math.max(0, (this.state[kind].cursor ?? 0) - READ_AGAIN_MS);
    const onEntries = (cloud: Entries, serverConfirmed: boolean, pendingWrites: boolean) => {
      if (this.stopped) return;
      this.replays.set(kind, () => onEntries(cloud, serverConfirmed, pendingWrites));
      const confirmed = serverConfirmed && !pendingWrites;
      this.change((state) => receive(state, cloud, confirmed, since));
      if (!confirmed) return;
      if (kind === "studyDays") this.sendStudyDaysSoon();
      else this.confirm(kind);
    };
    return observe(this.uid, onEntries, onError, since);
  }

  /** The server has said what it holds of one kind. */
  private confirm(kind: "progress" | "favorites" | "packs"): void {
    this.heard.add(kind);
    void this.send();
  }

  // MARK: Sending

  /** Sends what the account lacks. Calls that come while it runs are covered by the one running. */
  async send(): Promise<void> {
    if (this.sending || this.stopped) return;
    if (!hasUnsent(this.state)) {
      this.settle();
      return;
    }
    this.sending = true;
    this.setStatus("syncing");
    let sent = false;
    try {
      await this.sendPacks();
      if (this.stopped) return;
      // Sending packs can wait on the network, so only now is it known what else there is.
      this.change((state) => prepareToSend(state, this.catalog));
      const { progress: { unsent: progress }, favorites: { unsent: favorites } } = this.state;
      await Promise.all([
        this.cloud.writeCloudProgressBatch(this.uid, progress),
        this.cloud.writeCloudFavoritesBatch(this.uid, favorites),
      ]);
      if (this.stopped) return;
      this.change((state) => entriesSent(state, { progress, favorites }));
      this.settle();
      sent = true;
    } catch {
      this.setStatus(failure());
    } finally {
      this.sending = false;
    }
    if (this.stopped) return;
    this.owner.sendingEnded(sent);
    if (sent && hasUnsent(this.state)) void this.send();
  }

  private async sendPacks(): Promise<void> {
    const packs = this.state.unsentPacks;
    if (!packs) return;
    const merged = await this.cloud.mergeCloudCardPackState(
      this.uid, packs, this.catalog.orderedPackIds, this.catalog.packIdByCardId,
      { active: this.joinPacks, openPackIds: this.brought.packIds },
    );
    if (this.stopped) return;
    this.joinPacks = false;
    this.change((state) => packsSent(state, packs, merged, this.resetContext));
  }

  /** Nothing is on its way, so if the server has said all it holds, both are the same. */
  private settle(): void {
    if (this.heard.size < 3 || hasUnsent(this.state)) {
      this.setStatus("syncing");
      return;
    }
    const discardedAt = guestDiscardedAt();
    if (discardedAt !== null && !hasStudied(this.state, discardedAt)) {
      // The account had nothing to keep instead of the guest's.
      forgetGuestDiscarded();
      this.join(localLearnerState.readGuest());
      void this.send();
      return;
    }
    localLearnerState.clearGuest();
    this.brought = { packIds: [], dayKeys: new Set() };
    this.setStatus("synced");
    this.sendStudyDaysSoon();
  }

  private setStatus(status: SyncStatus): void {
    if (this.stopped) return;
    this.status = status;
    this.owner.showSyncStatus(status);
  }

  private sendStudyDaysSoon(): void {
    if (this.sendingStudyDays) return;
    this.studyDaysTimer ??= setTimeout(() => {
      this.studyDaysTimer = null;
      void this.sendStudyDays();
    }, STUDY_DAYS_DELAY_MS);
  }

  /** Waits for the rest, because the database refuses days that do not match the open packs. */
  private async sendStudyDays(): Promise<void> {
    if (this.stopped || this.status !== "synced") return;
    const { unsent: days } = prepareToSend(this.state, this.catalog).studyDays;
    if (Object.keys(days).length === 0) return;
    this.sendingStudyDays = true;
    try {
      await this.cloud.writeCloudStudyDaysBatch(this.uid, days);
    } catch {
      return;
    } finally {
      // Until here, because a refused write is heard of again, which must not send it at once.
      this.sendingStudyDays = false;
    }
    if (this.stopped) return;
    this.change((state) => studyDaysSent(state, days));
    this.sendStudyDaysSoon();
  }
}

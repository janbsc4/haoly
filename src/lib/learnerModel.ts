import type { User } from "firebase/auth";

import { clearConversations } from "./conversationStorage";
import type { CloudClient } from "./firebaseLoader";
import { signInWithGuest, type GuestStudy } from "./guestStudy";
import {
  freshLearner,
  openGuest,
  openPack,
  recordAnswer,
  starCard,
  type Answer,
  type Catalog,
  type LearnerState,
} from "./learnerState";
import { localLearnerState } from "./localLearnerState";
import { renewStudyDaysSource, studyDaysSource } from "./localStudyDays";
import type { NoticeKey } from "./messages";
import { nextClientTimestamp } from "./study";
import { SyncEngine, type StudyOwner, type SyncStatus } from "./syncEngine";

/** "local" is a guest, whose study stays in this browser. */
export type SyncState = "local" | SyncStatus;

/** Everything the app shows of who is studying. */
export interface LearnerView {
  /** Null until it has been read from this browser. */
  readonly state: LearnerState | null;
  readonly user: User | null;
  readonly syncState: SyncState;
  /** Whether it is known who is studying, so that no guest's card flashes before an account's. */
  readonly authResolved: boolean;
  readonly firebaseReady: boolean;
  readonly storageAvailable: boolean;
  readonly resetting: boolean;
  readonly notice: NoticeKey | null;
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

interface LearnerModelOptions {
  catalog: Catalog;
  firebaseConfigured: boolean;
  loadFirebaseClient: () => Promise<CloudClient>;
}

// Firebase refuses to delete a user whose sign-in is older than about five
// minutes, so ask for a fresh one a little earlier.
const RECENT_SIGN_IN_MS = 4 * 60 * 1000;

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

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : "";
}

/**
 * Who is studying, a guest or an account, and what they have studied, saved in
 * this browser after each change. An account's `SyncEngine` saves and sends its own.
 */
export class LearnerModel implements StudyOwner {
  view: LearnerView;
  private onView: (view: LearnerView) => void = () => undefined;
  /** The latest state, also when only what is left to send has changed. */
  state: LearnerState | null = null;
  /** Null for a guest. */
  private engine: SyncEngine | null = null;
  private firebase: CloudClient | null = null;

  constructor(private readonly options: LearnerModelOptions) {
    this.view = {
      state: null,
      user: null,
      syncState: "local",
      authResolved: !options.firebaseConfigured || !wasSignedIn(),
      firebaseReady: false,
      storageAvailable: true,
      resetting: false,
      notice: null,
    };
  }

  /** Shows the guest at once and an account as soon as Firebase reports it. Returns what ends it. */
  start(onView: (view: LearnerView) => void): () => void {
    this.onView = onView;
    const sendAgain = () => void this.retry();
    this.showGuest();
    window.addEventListener("storage", this.showOtherTab);
    window.addEventListener("online", sendAgain);
    const stopAuth = this.options.firebaseConfigured ? this.followAuth() : undefined;
    return () => {
      window.removeEventListener("storage", this.showOtherTab);
      window.removeEventListener("online", sendAgain);
      stopAuth?.();
      this.stopSync();
    };
  }

  private followAuth(): () => void {
    let ended = false;
    let unsubscribe: () => void = () => undefined;
    // A wedged Firebase bundle (rare partial cache miss during the dynamic
    // import) must never trap the learner on the loading shell forever. After
    // a grace period the app proceeds as a guest, and a late auth resolution
    // takes over like any other sign-in.
    const watchdog = setTimeout(() => this.show({ authResolved: true }), AUTH_RESOLUTION_WATCHDOG_MS);
    const failed = (notice: NoticeKey) => this.show({ authResolved: true, syncState: "error", notice });
    this.options.loadFirebaseClient().then(
      (firebase) => {
        if (ended) return;
        this.firebase = firebase;
        this.show({ firebaseReady: true });
        unsubscribe = firebase.observeAuth(
          (user) => this.switchTo(user, firebase),
          () => failed("syncStartFailed"),
        );
      },
    ).catch(() => {
      if (!ended) failed("syncPrepareFailed");
    });
    return () => {
      ended = true;
      clearTimeout(watchdog);
      unsubscribe();
    };
  }

  /** The first call, with a user or null, is the word on who is studying. */
  private switchTo(user: User | null, firebase: CloudClient): void {
    this.stopSync();
    rememberSignedIn(user !== null);
    this.show({ user, authResolved: true });
    if (user) {
      this.startSync(user, firebase);
    } else {
      this.showGuest();
      this.show({ syncState: "local" });
    }
  }

  private startSync(user: User, firebase: CloudClient): void {
    this.engine = new SyncEngine(user.uid, firebase, this.options.catalog, this);
    this.engine.start();
  }

  private stopSync(): void {
    this.engine?.stop();
    this.engine = null;
  }

  // MARK: What is on screen

  private show(changed: Partial<LearnerView>): void {
    const next = { ...this.view, ...changed };
    if ((Object.keys(next) as Array<keyof LearnerView>).every((name) => next[name] === this.view[name])) return;
    this.view = next;
    this.onView(next);
  }

  showState(state: LearnerState): void {
    this.state = state;
    const shown = this.view.state;
    if (
      shown?.progress.entries !== state.progress.entries ||
      shown.favorites.entries !== state.favorites.entries ||
      shown.studyDays.entries !== state.studyDays.entries ||
      shown.packs !== state.packs
    ) this.show({ state });
  }

  showSyncStatus(syncState: SyncStatus): void {
    this.show({ syncState });
  }

  sendingEnded(sent: boolean): void {
    if (!sent) this.show({ notice: "willSyncWhenOnline" });
    else if (this.view.notice === "willSyncWhenOnline") this.clearNotice();
  }

  storageFailed(): void {
    this.show({ storageAvailable: false });
  }

  clearNotice = (): void => this.show({ notice: null });

  // MARK: Studying

  answer = (answer: Answer): void =>
    this.study((state) => recordAnswer(state, answer, this.options.catalog, studyDaysSource()));

  setFavorite = (cardId: string, favorite: boolean): void =>
    this.study((state) => starCard(state, cardId, favorite));

  openPack = (packId: string): void => {
    if (!this.options.catalog.orderedPackIds.includes(packId)) return;
    if (this.state?.packs.openPackIds.includes(packId)) return;
    this.study((state) => openPack(state, packId));
  };

  private study(step: (state: LearnerState) => LearnerState): void {
    if (!this.state) return;
    if (this.engine) {
      this.engine.study(step);
      return;
    }
    // From what is saved, because another tab may have added to it.
    const before = openGuest(localLearnerState.readGuest(), this.options.catalog);
    const next = step(before);
    this.showState(next);
    if (!localLearnerState.writeGuest(next, before)) this.storageFailed();
  }

  // MARK: Guests

  private showGuest(): void {
    const saved = localLearnerState.readGuest();
    const state = openGuest(saved, this.options.catalog);
    // Packs inferred from earlier study are kept from now on.
    if (!saved.packs) localLearnerState.writeGuestPacks(state.packs);
    this.showState(state);
    this.show({ storageAvailable: saved.available });
  }

  /** What a guest does in another tab shows here too. An account hears of it from the cloud. */
  private showOtherTab = (): void => {
    if (!this.engine) {
      this.showState(openGuest(localLearnerState.readGuest(), this.options.catalog));
    }
  };

  /** A guest with nothing studied, in place of whoever was here. */
  private startFreshGuest(resetAt?: number): void {
    localLearnerState.clearGuest();
    renewStudyDaysSource();
    const guest = freshLearner(this.options.catalog.orderedPackIds[0], resetAt);
    localLearnerState.writeGuestPacks(guest.packs);
    this.showState(guest);
  }

  // MARK: Accounts

  /** Sends what the account lacks, if it can now. */
  retry = async (): Promise<void> => {
    await this.engine?.send();
  };

  resetStudy = async (): Promise<boolean> => {
    const { engine } = this;
    if (!engine) {
      this.startFreshGuest(nextClientTimestamp(this.state?.packs));
      this.show({ notice: "localResetDone" });
      return true;
    }
    this.show({ resetting: true, notice: null });
    try {
      const done = await engine.startOver(this.options.catalog.orderedPackIds[0]);
      if (!done) return false;
      renewStudyDaysSource();
      this.show({ notice: "accountResetDone" });
      return true;
    } catch {
      this.show({ notice: "accountResetFailed" });
      return false;
    } finally {
      this.show({ resetting: false });
    }
  };

  signIn = async (guest: GuestStudy): Promise<void> => {
    this.clearNotice();
    const { firebase } = this;
    if (!firebase) {
      this.show({ notice: "syncPreparing" });
      return;
    }
    try {
      await signInWithGuest(guest, () => firebase.signInWithGoogle());
    } catch (error) {
      // Closing the Google window is a choice, not a failure.
      if (!SILENT_SIGN_IN_CODES.has(errorCode(error))) this.show({ notice: "signInFailed" });
    }
  };

  signOut = async (): Promise<void> => {
    this.leaveAccount({ keepUnsent: true });
    try {
      await this.firebase?.signOutFromFirebase();
    } catch {
      // Local account state has already been isolated from the fresh guest session.
    } finally {
      this.show({ notice: "signedOut" });
    }
  };

  /**
   * `beforeDeleting` runs before any study data is deleted, with a fresh ID
   * token, for work that needs the account to still exist (such as removing
   * reminder subscriptions). If it throws, nothing is deleted.
   */
  deleteAccount = async (beforeDeleting?: (idToken: string) => Promise<void>): Promise<DeleteAccountResult> => {
    const { firebase, view: { user } } = this;
    if (!user || !firebase) return "failed";
    this.clearNotice();
    try {
      const token = await user.getIdTokenResult(true);
      if (Date.now() - Date.parse(token.authTime) > RECENT_SIGN_IN_MS) return "needs-recent-sign-in";
      await beforeDeleting?.(token.token);
    } catch {
      return "failed";
    }

    // Nothing may react to the deletion or write anything back.
    this.engine?.stop();
    try {
      await firebase.deleteCloudStudyData(user.uid);
    } catch {
      this.startSync(user, firebase);
      return "failed";
    }
    try {
      await firebase.deleteAuthUser(user);
    } catch {
      return "incomplete";
    }

    clearConversations(user.uid);
    this.leaveAccount({ keepUnsent: false });
    this.show({ notice: "accountDeleted" });
    return "deleted";
  };

  /** Hands this device back to a guest. The account's study stays only in the cloud. */
  private leaveAccount(options: { keepUnsent: boolean }): void {
    const { user } = this.view;
    this.stopSync();
    if (user) localLearnerState.clearAccount(user.uid, options);
    rememberSignedIn(false);
    this.show({ user: null, syncState: "local" });
    this.startFreshGuest();
  }
}

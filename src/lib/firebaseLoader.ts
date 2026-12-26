type FirebaseAuthModule = typeof import("./firebaseAuth");
type FirebaseSyncModule = typeof import("./firebaseClient");
type AccountAuthModule = typeof import("./accountAuth");

export type ProgressSyncFirebaseClient = Pick<
  FirebaseAuthModule,
  "observeAuth" | "signInWithGoogle" | "signOutFromFirebase"
> &
  Pick<AccountAuthModule, "deleteAuthUser"> &
  Pick<
    FirebaseSyncModule,
    | "deleteCloudStudyData"
    | "mergeCloudCardPackState"
    | "observeCloudCardPackState"
    | "observeCloudFavorites"
    | "observeCloudProgress"
    | "observeCloudStudyDays"
    | "resetCloudStudyState"
    | "writeCloudFavoritesBatch"
    | "writeCloudProgressBatch"
    | "writeCloudStudyDaysBatch"
  >;

const loadFirebaseSync = () => import("./firebaseClient");

// Subscribes once Firestore has loaded; unsubscribing before then cancels it.
function observeOnceLoaded(
  subscribe: (sync: FirebaseSyncModule) => () => void,
  onError: (error: Error) => void,
): () => void {
  let active = true;
  let unsubscribe: (() => void) | null = null;
  loadFirebaseSync().then(
    (sync) => {
      if (active) unsubscribe = subscribe(sync);
    },
    (error: unknown) => {
      if (active) onError(error instanceof Error ? error : new Error(String(error)));
    },
  );
  return () => {
    active = false;
    unsubscribe?.();
  };
}

let clientPromise: Promise<ProgressSyncFirebaseClient> | null = null;

/**
 * Every visitor needs auth to learn whether someone is signed in, but only
 * signed-in learners sync, so Firestore (most of the Firebase bundle) loads
 * on the first sync call instead of with auth.
 */
export function loadFirebaseClient(): Promise<ProgressSyncFirebaseClient> {
  clientPromise ??= import("./firebaseAuth").then(
    (auth): ProgressSyncFirebaseClient => ({
      observeAuth: auth.observeAuth,
      signInWithGoogle: auth.signInWithGoogle,
      signOutFromFirebase: auth.signOutFromFirebase,
      deleteAuthUser: async (...args) => (await import("./accountAuth")).deleteAuthUser(...args),
      deleteCloudStudyData: async (...args) =>
        (await loadFirebaseSync()).deleteCloudStudyData(...args),
      mergeCloudCardPackState: async (...args) =>
        (await loadFirebaseSync()).mergeCloudCardPackState(...args),
      resetCloudStudyState: async (...args) =>
        (await loadFirebaseSync()).resetCloudStudyState(...args),
      writeCloudFavoritesBatch: async (...args) =>
        (await loadFirebaseSync()).writeCloudFavoritesBatch(...args),
      writeCloudProgressBatch: async (...args) =>
        (await loadFirebaseSync()).writeCloudProgressBatch(...args),
      writeCloudStudyDaysBatch: async (...args) =>
        (await loadFirebaseSync()).writeCloudStudyDaysBatch(...args),
      observeCloudCardPackState: (uid, onState, onError) =>
        observeOnceLoaded((sync) => sync.observeCloudCardPackState(uid, onState, onError), onError),
      observeCloudFavorites: (uid, onFavorites, onError) =>
        observeOnceLoaded((sync) => sync.observeCloudFavorites(uid, onFavorites, onError), onError),
      observeCloudProgress: (uid, onProgress, onError) =>
        observeOnceLoaded((sync) => sync.observeCloudProgress(uid, onProgress, onError), onError),
      observeCloudStudyDays: (uid, onDays, onError) =>
        observeOnceLoaded((sync) => sync.observeCloudStudyDays(uid, onDays, onError), onError),
    }),
  );
  return clientPromise;
}

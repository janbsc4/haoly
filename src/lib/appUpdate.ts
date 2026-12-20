/**
 * A Home Screen app on iPhone resumes the page it left in memory instead of loading it again,
 * sometimes for days, so it keeps running whichever version was live when it last started.
 * Each build stamps its id on the study page and publishes the same id in `version.json`;
 * when the learner comes back to the app, we ask which build is live and reload if it changed.
 */

export const BUILD_META_NAME = "haoly-build";
export const VERSION_FILE = "version.json";
/** Coming back several times a minute costs one request, not one per return. */
export const MIN_CHECK_GAP_MS = 60_000;
/** Remembers which build the last automatic reload was for, so a stale cache can never cause a loop. */
export const RELOADED_FOR_KEY = "haoly:reloaded-for-build:v1";

export interface UpdateCheckEnvironment {
  currentBuild: string;
  versionUrl: string;
  fetch: typeof fetch;
  reload: () => void;
  now: () => number;
  /** sessionStorage: survives the reload, forgets when the app closes. */
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  /** True while the learner has typed something not sent yet, such as a message to Léi. */
  hasUnsentText: () => boolean;
}

/** The build the server is serving now, or null when offline or the answer is unusable. */
export async function fetchLiveBuild(versionUrl: string, fetchImpl: typeof fetch): Promise<string | null> {
  try {
    // no-store skips the HTTP cache, which GitHub Pages lets keep files for ten minutes.
    const response = await fetchImpl(versionUrl, { cache: "no-store" });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    const build = (body as { build?: unknown } | null)?.build;
    return typeof build === "string" && build ? build : null;
  } catch {
    return null;
  }
}

function readStorage(storage: UpdateCheckEnvironment["storage"], key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage: UpdateCheckEnvironment["storage"], key: string, value: string) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Private modes can refuse storage; the next check simply tries again.
  }
}

/**
 * Returns a check to run whenever the learner may have come back. It asks the server at most once a
 * minute and reloads only for a build it has not already reloaded for.
 */
export function createUpdateCheck(env: UpdateCheckEnvironment): () => Promise<boolean> {
  let lastCheck = -Infinity;
  let running = false;

  return async function checkForUpdate() {
    const startedAt = env.now();
    if (running || startedAt - lastCheck < MIN_CHECK_GAP_MS) return false;
    running = true;
    lastCheck = startedAt;
    try {
      const live = await fetchLiveBuild(env.versionUrl, env.fetch);
      if (!live || live === env.currentBuild) return false;
      if (readStorage(env.storage, RELOADED_FOR_KEY) === live) return false;
      if (env.hasUnsentText()) {
        // Try again on the next return rather than throw away what they typed.
        lastCheck = -Infinity;
        return false;
      }
      writeStorage(env.storage, RELOADED_FOR_KEY, live);
      env.reload();
      return true;
    } finally {
      running = false;
    }
  };
}

/** Any text field holding something typed but not sent. */
export function documentHasUnsentText(doc: Document): boolean {
  return [...doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([type]), input[type=text], input[type=search]")]
    .some((field) => field.value.trim() !== "");
}

/**
 * Reads the build id the page was built with and checks for a newer one now and whenever the
 * page comes back into view. Safe to call on any page: without the stamp it does nothing.
 */
export function watchForNewVersion(win: Window = window): () => void {
  const doc = win.document;
  const currentBuild = doc.querySelector<HTMLMetaElement>(`meta[name="${BUILD_META_NAME}"]`)?.content;
  if (!currentBuild) return () => undefined;

  let storage: Storage | null;
  try {
    storage = win.sessionStorage;
  } catch {
    // Some privacy settings make even reading sessionStorage throw.
    storage = null;
  }

  const check = createUpdateCheck({
    currentBuild,
    versionUrl: new URL(`${import.meta.env.BASE_URL}${VERSION_FILE}`, win.location.href).href,
    fetch: win.fetch.bind(win),
    reload: () => win.location.reload(),
    now: () => Date.now(),
    storage,
    hasUnsentText: () => documentHasUnsentText(doc),
  });
  const checkIfVisible = () => {
    if (doc.visibilityState === "visible") void check();
  };

  // iOS reports a resumed Home Screen app through any of these, depending on the version.
  doc.addEventListener("visibilitychange", checkIfVisible);
  win.addEventListener("pageshow", checkIfVisible);
  win.addEventListener("focus", checkIfVisible);
  checkIfVisible();

  return () => {
    doc.removeEventListener("visibilitychange", checkIfVisible);
    win.removeEventListener("pageshow", checkIfVisible);
    win.removeEventListener("focus", checkIfVisible);
  };
}

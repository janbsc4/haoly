export const HOME_SCREEN_HINT_DISMISSED_KEY = "yuwenke:home-screen-hint-dismissed:v1";

/**
 * How this browser can add Haoly to the home screen.
 * - installed: already running as an installed app
 * - native: the browser handed us its own install window (feature detection, no browser names)
 * - ios: iPhone or iPad browsers, which only offer the Share menu
 * - android-menu: Firefox on Android, which installs from its own menu
 * - none: in-app browsers, webviews and everything else
 */
export type InstallKind = "installed" | "native" | "ios" | "android-menu" | "none";

export interface InstallState {
  kind: InstallKind;
  /** The learner closed the invitation or declined the native window before. */
  dismissed: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface InstallEnvironment {
  userAgent: string;
  maxTouchPoints: number;
  displayModeStandalone: boolean;
  navigatorStandalone: boolean;
  nativePromptCaptured: boolean;
  installedDuringVisit: boolean;
}

// Facebook, Instagram, Line, TikTok, WeChat and similar embedded browsers cannot add apps to the home screen.
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|TikTok|musical_ly|Snapchat|Twitter|GSA\/|; wv\)|LinkedInApp|Pinterest/;

/** iPhones and iPads, where every browser is Safari underneath. */
export function isAppleTouchDevice({ userAgent, maxTouchPoints }: Pick<Navigator, "userAgent" | "maxTouchPoints">): boolean {
  // iPadOS 13+ reports a Mac; only touch hardware tells it apart.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
}

/** Pure decision: which installation route this browser offers. */
export function detectInstallKind(env: InstallEnvironment): InstallKind {
  const { userAgent: ua } = env;
  if (env.installedDuringVisit || env.displayModeStandalone || env.navigatorStandalone) return "installed";
  if (IN_APP_BROWSER.test(ua)) return "none";
  if (env.nativePromptCaptured) return "native";
  // Webviews omit the Safari token. Firefox, Edge and Opera are left out because our steps were not checked there.
  if (isAppleTouchDevice(env) && /Safari\//.test(ua) && !/FxiOS|EdgiOS|OPiOS/.test(ua)) return "ios";
  if (/Android/.test(ua) && /Firefox\//.test(ua)) return "android-menu";
  return "none";
}

let captured: BeforeInstallPromptEvent | null = null;
let installedDuringVisit = false;
let listening = false;
const listeners = new Set<() => void>();
// Used when the browser blocks localStorage, so a dismissal still lasts for the visit.
let memoryDismissed = false;
let snapshot: InstallState = { kind: "none", dismissed: false };

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(HOME_SCREEN_HINT_DISMISSED_KEY) === "1" || memoryDismissed;
  } catch {
    return memoryDismissed;
  }
}

function currentEnvironment(): InstallEnvironment {
  return {
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    displayModeStandalone: window.matchMedia?.("(display-mode: standalone)").matches ?? false,
    navigatorStandalone: isAppleHomeScreenApp(),
    nativePromptCaptured: captured !== null,
    installedDuringVisit,
  };
}

function refresh() {
  const next: InstallState = { kind: detectInstallKind(currentEnvironment()), dismissed: readDismissed() };
  if (next.kind === snapshot.kind && next.dismissed === snapshot.dismissed) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

/**
 * Chrome-family browsers can fire `beforeinstallprompt` before React hydrates, so the study page
 * calls this from a tiny script. Safe to call more than once.
 */
export function captureInstallEvents(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    // Keep the event for the learner's tap; the browser would otherwise show its own mini-bar.
    event.preventDefault();
    captured = event as BeforeInstallPromptEvent;
    refresh();
  });
  window.addEventListener("appinstalled", () => {
    captured = null;
    installedDuringVisit = true;
    refresh();
  });
  refresh();
}

export function subscribeToInstallState(listener: () => void): () => void {
  captureInstallEvents();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallState(): InstallState {
  // Idempotent; makes the first read accurate even before anything subscribed.
  captureInstallEvents();
  return snapshot;
}

export const SERVER_INSTALL_STATE: InstallState = { kind: "none", dismissed: false };

/** Remember that the learner closed the invitation or declined the native window. */
export function rememberInstallDismissed(): void {
  memoryDismissed = true;
  try {
    window.localStorage.setItem(HOME_SCREEN_HINT_DISMISSED_KEY, "1");
  } catch {
    // The dismissal still holds for this visit.
  }
  refresh();
}

/** Phones and tablets, where an installed app is most useful; computers use the account menu. */
export function isPhoneOrTablet(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches ?? false;
}

/**
 * Running as an iPhone or iPad Home Screen app, which starts without the browser's progress or sign-in.
 * Only Apple defines `navigator.standalone`; Android apps share the browser's storage.
 */
export function isAppleHomeScreenApp(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export type NativeInstallResult = "accepted" | "dismissed" | "unavailable";

/** Opens the browser's own install window. Must be called from a tap. */
export async function requestNativeInstall(): Promise<NativeInstallResult> {
  const event = captured;
  if (!event) return "unavailable";
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === "accepted") {
      captured = null;
      installedDuringVisit = true;
      refresh();
      return "accepted";
    }
    rememberInstallDismissed();
    return "dismissed";
  } catch {
    // A used or revoked event cannot open the window again; wait for a fresh one.
    captured = null;
    refresh();
    return "unavailable";
  }
}

/** Test hook: forget everything captured in this module instance. */
export function resetInstallStateForTests(): void {
  captured = null;
  installedDuringVisit = false;
  memoryDismissed = false;
  snapshot = { kind: "none", dismissed: false };
  listeners.clear();
}

/** Test hook: recompute after changing the simulated browser. */
export function refreshInstallStateForTests(): void {
  refresh();
}

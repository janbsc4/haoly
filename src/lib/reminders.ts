import type { ReminderFrequency } from "../../shared/reminders";
import { REMINDERS_STATE_KEY, pushSupported, remindersConfigured } from "./remindersSupport";

/**
 * Browser half of study reminders: asks permission, subscribes to push and tells the Worker.
 * Loaded lazily, only when the learner opens a reminder prompt or already has reminders on.
 * Notification.requestPermission is called only inside enableReminders, which the UI calls
 * straight from the learner's click on "Every day" or "Every week".
 */
export const REMINDER_LOCAL_TIME = "19:00";

export type ReminderLocale = "es" | "en";
export type GetIdToken = () => Promise<string | null>;

export interface StoredReminders {
  /** Null once switched off; kept while a server deletion still has to be retried. */
  frequency: ReminderFrequency | null;
  endpoint: string | null;
  timeZone: string;
  locale: ReminderLocale;
  /** Who the server was last told this device belongs to: a Firebase uid or "guest". */
  account: string;
  /** Endpoints the server may still hold although this browser already unsubscribed. */
  pendingDeletions: string[];
}

export type EnableResult = "enabled" | "denied" | "dismissed" | "failed";

function apiUrl(): string | undefined {
  return import.meta.env.PUBLIC_REMINDERS_API_URL || undefined;
}
function vapidKey(): string | undefined {
  return import.meta.env.PUBLIC_REMINDERS_VAPID_KEY || undefined;
}

// ---- local state -----------------------------------------------------------------------------

let memoryState: StoredReminders | null = null;
// Whichever way the learner signed in, later requests use their current token.
let currentGetIdToken: GetIdToken | null = null;

export function readStoredReminders(): StoredReminders | null {
  try {
    const raw = window.localStorage.getItem(REMINDERS_STATE_KEY);
    if (raw === null) return memoryState;
    const value = JSON.parse(raw) as Partial<StoredReminders>;
    if (typeof value.timeZone === "string" && typeof value.account === "string" && Array.isArray(value.pendingDeletions)) {
      return value as StoredReminders;
    }
  } catch {
    // Fall through to what this visit remembers.
  }
  return memoryState;
}

function writeStoredReminders(state: StoredReminders | null): void {
  try {
    if (state === null || (state.frequency === null && state.pendingDeletions.length === 0)) {
      window.localStorage.removeItem(REMINDERS_STATE_KEY);
    } else {
      window.localStorage.setItem(REMINDERS_STATE_KEY, JSON.stringify(state));
    }
    memoryState = null;
  } catch {
    // Blocked storage: reminders still work for this visit and the next visit will ask again.
    memoryState = state;
  }
}

// ---- helpers ---------------------------------------------------------------------------------

const currentTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
export const pageLocale = (): ReminderLocale => (document.documentElement.lang === "es" ? "es" : "en");

function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** The uid in a Firebase ID token. Only used to notice that the account changed, never trusted. */
function accountFromToken(token: string | null): string {
  if (!token) return "guest";
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(payload)) as { user_id?: string; sub?: string };
    return claims.user_id ?? claims.sub ?? "account";
  } catch {
    return "account";
  }
}

async function authorization(getIdToken: GetIdToken | null): Promise<{ headers: Record<string, string>; account: string }> {
  let token: string | null = null;
  try {
    token = getIdToken ? await getIdToken() : null;
  } catch {
    // Guests and expired sessions send no token; the reminder still works.
  }
  return {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    account: accountFromToken(token),
  };
}

async function send(method: "PUT" | "DELETE", path: string, body: unknown, headers: Record<string, string>): Promise<void> {
  const url = apiUrl();
  if (!url) throw new Error("Reminders are not configured.");
  const response = await fetch(`${url.replace(/\/$/, "")}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "omit",
  });
  if (!response.ok) throw new Error(`Reminders request failed with ${response.status}.`);
}

async function registration(): Promise<ServiceWorkerRegistration> {
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL });
  return navigator.serviceWorker.ready;
}

async function existingSubscription(): Promise<PushSubscription | null> {
  try {
    const worker = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
    return (await worker?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

function requestBody(subscription: PushSubscription, frequency: ReminderFrequency, timeZone: string, locale: ReminderLocale) {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("The browser returned an incomplete subscription.");
  return { subscription: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }, frequency, timeZone, locale };
}

// ---- turning reminders on --------------------------------------------------------------------

/**
 * Asks for permission, subscribes and tells the Worker. Call it directly from the click that
 * chose the frequency: the permission request must happen inside the user gesture, before any await.
 */
export async function enableReminders(frequency: ReminderFrequency, getIdToken: GetIdToken | null = currentGetIdToken): Promise<EnableResult> {
  const permissionRequest = Notification.requestPermission();
  let permission: NotificationPermission;
  try {
    permission = await permissionRequest;
  } catch {
    return "failed";
  }
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "dismissed";

  let created: PushSubscription | null = null;
  try {
    const worker = await registration();
    let subscription = await worker.pushManager.getSubscription();
    if (!subscription) {
      subscription = created = await worker.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToBytes(vapidKey() ?? ""),
      });
    }
    const timeZone = currentTimeZone();
    const locale = pageLocale();
    const { headers, account } = await authorization(getIdToken);
    await send("PUT", "", requestBody(subscription, frequency, timeZone, locale), headers);
    const previous = readStoredReminders();
    writeStoredReminders({
      frequency,
      endpoint: subscription.endpoint,
      timeZone,
      locale,
      account,
      pendingDeletions: previous?.pendingDeletions ?? [],
    });
    return "enabled";
  } catch {
    // Leave nothing half-made: a subscription the server never heard of would only confuse later visits.
    await created?.unsubscribe().catch(() => false);
    return "failed";
  }
}

// ---- turning reminders off -------------------------------------------------------------------

/**
 * Deletes the device at the server, then unsubscribes in the browser. When the server cannot be
 * reached the browser still unsubscribes so nothing arrives, and the deletion is retried on a later visit.
 */
export async function disableReminders(getIdToken: GetIdToken | null = currentGetIdToken): Promise<void> {
  const stored = readStoredReminders();
  const subscription = await existingSubscription();
  const endpoint = subscription?.endpoint ?? stored?.endpoint ?? null;
  const pending = new Set(stored?.pendingDeletions ?? []);

  if (endpoint) {
    try {
      const { headers } = await authorization(getIdToken);
      await send("DELETE", "", { endpoint }, headers);
      pending.delete(endpoint);
    } catch {
      pending.add(endpoint);
    }
  }
  await subscription?.unsubscribe().catch(() => false);
  writeStoredReminders({
    frequency: null,
    endpoint: null,
    timeZone: stored?.timeZone ?? currentTimeZone(),
    locale: stored?.locale ?? pageLocale(),
    account: stored?.account ?? "guest",
    pendingDeletions: [...pending],
  });
}

async function retryPendingDeletions(state: StoredReminders, headers: Record<string, string>): Promise<StoredReminders> {
  const remaining: string[] = [];
  for (const endpoint of state.pendingDeletions) {
    try {
      await send("DELETE", "", { endpoint }, headers);
    } catch {
      remaining.push(endpoint);
    }
  }
  return { ...state, pendingDeletions: remaining };
}

// ---- every visit -----------------------------------------------------------------------------

/**
 * Call when the signed-in account is known or changes (pass null for a guest). Quietly re-sends
 * the device only when the endpoint, time zone, locale or account changed since the last accepted
 * request, and turns reminders off locally when the browser permission was revoked.
 * Later enable/disable calls use the same token getter.
 */
export async function syncReminderAccount(getIdToken: GetIdToken | null): Promise<void> {
  currentGetIdToken = getIdToken;
  if (!remindersConfigured() || !pushSupported()) return;
  let state = readStoredReminders();
  if (!state) return;

  const { headers, account } = await authorization(getIdToken);
  if (state.pendingDeletions.length > 0) {
    state = await retryPendingDeletions(state, headers);
    writeStoredReminders(state);
  }
  if (state.frequency === null) return;

  const subscription = await existingSubscription();
  if (Notification.permission !== "granted") {
    // The learner revoked notifications in the browser; remember they are off and retry the server cleanup.
    await subscription?.unsubscribe().catch(() => false);
    const stale = new Set(state.pendingDeletions);
    if (state.endpoint) stale.add(state.endpoint);
    writeStoredReminders({ ...state, frequency: null, endpoint: null, pendingDeletions: [...stale] });
    return;
  }

  const timeZone = currentTimeZone();
  const locale = pageLocale();
  try {
    const worker = await registration();
    const active = subscription ?? (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToBytes(vapidKey() ?? ""),
    }));
    const unchanged = active.endpoint === state.endpoint && timeZone === state.timeZone &&
      locale === state.locale && account === state.account;
    if (unchanged) return;
    await send("PUT", "", requestBody(active, state.frequency, timeZone, locale), headers);
    writeStoredReminders({ ...state, endpoint: active.endpoint, timeZone, locale, account });
  } catch {
    // Offline or the Worker is down: try again on the next visit.
  }
}

/** Removes this account's reminder devices at the server, for account deletion, then forgets them here. */
export async function removeAccountReminders(idToken: string): Promise<void> {
  await send("DELETE", "/account", undefined, { Authorization: `Bearer ${idToken}` });
  const subscription = pushSupported() ? await existingSubscription() : null;
  await subscription?.unsubscribe().catch(() => false);
  writeStoredReminders(null);
}

export function resetRemindersForTests(): void {
  memoryState = null;
  currentGetIdToken = null;
}

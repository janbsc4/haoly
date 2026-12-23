import { DEFAULT_REMINDER_HOUR, isReminderHour } from "../../shared/reminderHour";
import type { ReminderFrequency, ReminderTestResult } from "../../shared/reminders";
import { currentFirebaseUser } from "./firebaseAuth";
import { REMINDERS_STATE_KEY, pushSupported, remindersConfigured } from "./remindersSupport";

/**
 * Browser half of study reminders: asks permission, subscribes to push and tells the Worker.
 * Loaded lazily, only when the learner opens a reminder prompt or already has reminders on.
 * Notification.requestPermission is called only inside enableReminders, which the UI calls
 * straight from the learner's click on "Every day" or "Every week".
 */
// The server forgets a device when its push service calls it gone, even by mistake, and can't
// tell the browser. Confirming now and then keeps "on" true; it never moves the next reminder.
const CONFIRM_EVERY_MS = 3 * 24 * 60 * 60 * 1000;

export type ReminderLocale = "es" | "en";

export interface StoredReminders {
  /** Null once switched off; kept while a server deletion still has to be retried. */
  frequency: ReminderFrequency | null;
  /** Local hour, 0 to 23. Settings saved before the hour existed mean the default. */
  hour: number;
  endpoint: string | null;
  timeZone: string;
  locale: ReminderLocale;
  /** Who the server was last told this device belongs to: a Firebase uid or "guest". */
  account: string;
  /** When the server last accepted this device, in milliseconds. */
  confirmedAt: number;
  /** Endpoints the server may still hold although this browser already unsubscribed. */
  pendingDeletions: string[];
}

/** "refused": the push service would not take a notification for this device, so reminders stay off. */
export type EnableResult = "enabled" | "denied" | "dismissed" | "failed" | "refused";

export interface EnableOutcome {
  result: EnableResult;
  /** When the first reminder is due, in milliseconds; null unless a test notification was just sent. */
  nextReminderAt: number | null;
}
export type HourResult = "saved" | "denied" | "failed";

function apiUrl(): string | undefined {
  return import.meta.env.PUBLIC_REMINDERS_API_URL || undefined;
}
function vapidKey(): string | undefined {
  return import.meta.env.PUBLIC_REMINDERS_VAPID_KEY || undefined;
}

// ---- local state -----------------------------------------------------------------------------

let memoryState: StoredReminders | null = null;

export function readStoredReminders(): StoredReminders | null {
  try {
    const raw = window.localStorage.getItem(REMINDERS_STATE_KEY);
    if (raw === null) return memoryState;
    const value = JSON.parse(raw) as Partial<StoredReminders>;
    if (typeof value.timeZone === "string" && typeof value.account === "string" &&
      typeof value.confirmedAt === "number" && Array.isArray(value.pendingDeletions)) {
      return { ...value, hour: isReminderHour(value.hour) ? value.hour : DEFAULT_REMINDER_HOUR } as StoredReminders;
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

/**
 * Who this device's reminders belong to. A signed-in learner whose token can't be
 * refreshed throws rather than subscribing as a guest, which would hide the device
 * from account deletion.
 */
async function currentOwner(): Promise<{ headers: Record<string, string>; account: string }> {
  const user = currentFirebaseUser();
  if (!user || user.isAnonymous) return { headers: {}, account: "guest" };
  return { headers: { Authorization: `Bearer ${await user.getIdToken()}` }, account: user.uid };
}

class ReminderRequestError extends Error {
  constructor(readonly status: number) {
    super(`Reminders request failed with ${status}.`);
  }
}

async function send(method: "PUT" | "DELETE" | "POST", path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  const url = apiUrl();
  if (!url) throw new Error("Reminders are not configured.");
  const response = await fetch(`${url.replace(/\/$/, "")}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "omit",
  });
  if (!response.ok) throw new ReminderRequestError(response.status);
  return response;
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

function requestBody(subscription: PushSubscription, frequency: ReminderFrequency, hour: number, timeZone: string, locale: ReminderLocale) {
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("The browser returned an incomplete subscription.");
  return { subscription: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }, frequency, hour, timeZone, locale };
}

/**
 * Subscribes if needed, then sends the device with these settings and remembers them. Permission
 * must already be granted. Returns false, with nothing half-made left behind, when any step fails.
 */
async function saveDevice(frequency: ReminderFrequency, hour: number): Promise<boolean> {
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
    const { headers, account } = await currentOwner();
    await send("PUT", "", requestBody(subscription, frequency, hour, timeZone, locale), headers);
    const previous = readStoredReminders();
    writeStoredReminders({
      frequency,
      hour,
      endpoint: subscription.endpoint,
      timeZone,
      locale,
      account,
      confirmedAt: Date.now(),
      pendingDeletions: previous?.pendingDeletions ?? [],
    });
    return true;
  } catch {
    // A subscription the server never heard of would only confuse later visits.
    await created?.unsubscribe().catch(() => false);
    return false;
  }
}

// ---- turning reminders on --------------------------------------------------------------------

/**
 * Has the Worker send a notification to this device now, so a delivery problem shows while the
 * learner is looking instead of as silence the next day.
 */
async function sendTestNotification(): Promise<EnableOutcome> {
  try {
    const response = await send("POST", "/test", { endpoint: readStoredReminders()?.endpoint });
    const { nextReminderAt } = (await response.json()) as Partial<ReminderTestResult>;
    return { result: "enabled", nextReminderAt: typeof nextReminderAt === "number" ? nextReminderAt : null };
  } catch (error) {
    if (error instanceof ReminderRequestError && error.status === 502) {
      await disableReminders();
      return { result: "refused", nextReminderAt: null };
    }
    // The device is saved; only the test is missing (offline again, or the daily limit).
    return { result: "enabled", nextReminderAt: null };
  }
}

/**
 * Asks for permission, subscribes, tells the Worker and has it send a test notification. Call it
 * directly from the click that chose the frequency: the permission request must happen inside the
 * user gesture, before any await.
 * Without an hour, keeps the one saved here, or the default.
 */
export async function enableReminders(
  frequency: ReminderFrequency,
  hour: number = readStoredReminders()?.hour ?? DEFAULT_REMINDER_HOUR,
): Promise<EnableOutcome> {
  const stopped = (result: EnableResult): EnableOutcome => ({ result, nextReminderAt: null });
  const permissionRequest = Notification.requestPermission();
  let permission: NotificationPermission;
  try {
    permission = await permissionRequest;
  } catch {
    return stopped("failed");
  }
  if (permission === "denied") return stopped("denied");
  if (permission !== "granted") return stopped("dismissed");
  return (await saveDevice(frequency, hour)) ? sendTestNotification() : stopped("failed");
}

/**
 * Moves reminders that are already on to another hour, with one request. The Worker counts
 * every write against a small daily limit, so call this once per confirmed change.
 */
export async function changeReminderHour(hour: number): Promise<HourResult> {
  const frequency = readStoredReminders()?.frequency;
  if (!frequency || !isReminderHour(hour)) return "failed";
  // Revoked in the browser's settings since reminders were turned on.
  if (Notification.permission !== "granted") return "denied";
  return (await saveDevice(frequency, hour)) ? "saved" : "failed";
}

// ---- turning reminders off -------------------------------------------------------------------

/**
 * Deletes the device at the server, then unsubscribes in the browser. When the server cannot be
 * reached the browser still unsubscribes so nothing arrives, and the deletion is retried on a later visit.
 */
export async function disableReminders(): Promise<void> {
  const stored = readStoredReminders();
  const subscription = await existingSubscription();
  const endpoint = subscription?.endpoint ?? stored?.endpoint ?? null;
  const pending = new Set(stored?.pendingDeletions ?? []);

  if (endpoint) {
    try {
      await send("DELETE", "", { endpoint });
      pending.delete(endpoint);
    } catch {
      pending.add(endpoint);
    }
  }
  await subscription?.unsubscribe().catch(() => false);
  writeStoredReminders({
    frequency: null,
    hour: stored?.hour ?? DEFAULT_REMINDER_HOUR,
    endpoint: null,
    timeZone: stored?.timeZone ?? currentTimeZone(),
    locale: stored?.locale ?? pageLocale(),
    account: stored?.account ?? "guest",
    confirmedAt: 0,
    pendingDeletions: [...pending],
  });
}

async function retryPendingDeletions(state: StoredReminders): Promise<StoredReminders> {
  const remaining: string[] = [];
  for (const endpoint of state.pendingDeletions) {
    try {
      await send("DELETE", "", { endpoint });
    } catch {
      remaining.push(endpoint);
    }
  }
  return { ...state, pendingDeletions: remaining };
}

// ---- every visit -----------------------------------------------------------------------------

/**
 * Call once the account is known and whenever it or the language changes. Quietly re-sends the
 * device when the endpoint, time zone, locale or account changed since the last accepted request,
 * or that was a few days ago, and turns reminders off locally when the browser permission was revoked.
 */
export async function syncReminders(): Promise<void> {
  if (!remindersConfigured() || !pushSupported()) return;
  let state = readStoredReminders();
  if (!state) return;

  if (state.pendingDeletions.length > 0) {
    state = await retryPendingDeletions(state);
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
    const { headers, account } = await currentOwner();
    const worker = await registration();
    const active = subscription ?? (await worker.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToBytes(vapidKey() ?? ""),
    }));
    const unchanged = active.endpoint === state.endpoint && timeZone === state.timeZone &&
      locale === state.locale && account === state.account &&
      Date.now() - state.confirmedAt < CONFIRM_EVERY_MS;
    if (unchanged) return;
    await send("PUT", "", requestBody(active, state.frequency, state.hour, timeZone, locale), headers);
    writeStoredReminders({ ...state, endpoint: active.endpoint, timeZone, locale, account, confirmedAt: Date.now() });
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
}

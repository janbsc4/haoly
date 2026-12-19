// The small, eager half of study reminders: is the feature offered here, and did the learner opt in?
// The rest lives in reminders.ts, which loads only when a reminder prompt or dialog opens.
export const REMINDERS_STATE_KEY = "yuwenke:reminders:v1";

export function remindersConfigured(): boolean {
  return Boolean(import.meta.env.PUBLIC_REMINDERS_API_URL && import.meta.env.PUBLIC_REMINDERS_VAPID_KEY);
}

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** "daily" or "weekly" when reminders are on in this browser; null otherwise. */
export function storedReminderFrequency(): "daily" | "weekly" | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(REMINDERS_STATE_KEY) ?? "null") as { frequency?: unknown } | null;
    return value?.frequency === "daily" || value?.frequency === "weekly" ? value.frequency : null;
  } catch {
    return null;
  }
}

/** Whether the question can still be asked: configured, supported, not blocked, not answered. */
export function remindersAskable(): boolean {
  return remindersConfigured() && pushSupported() && Notification.permission !== "denied" && storedReminderFrequency() === null;
}

/** Whether the account menu should offer reminders at all. */
export function remindersMenuAvailable(): boolean {
  if (!remindersConfigured() || !pushSupported()) return false;
  return storedReminderFrequency() !== null || Notification.permission !== "denied";
}

/** Whether a visit has anything to keep in step: reminders on, or a server deletion to retry. */
export function hasStoredReminders(): boolean {
  try {
    return window.localStorage.getItem(REMINDERS_STATE_KEY) !== null;
  } catch {
    return false;
  }
}

import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import type { ReminderPushMessage } from "../../shared/reminders";
import type { VapidConfig } from "./webPush";

export interface ReminderEnv {
  REMINDERS_ENABLED: string;
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT: string;
  REMINDERS_NETWORK_DAILY_LIMIT: string;
  REMINDERS_MAX_SUBSCRIPTIONS: string;
  STUDY_REMINDERS: DurableObjectNamespace;
}

/** Reminders run only when switched on and both halves of the VAPID key pair exist. */
export function vapidConfig(env: ReminderEnv): VapidConfig | null {
  if (env.REMINDERS_ENABLED !== "true") return null;
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: env.VAPID_SUBJECT };
}

export function reminderLimits(env: ReminderEnv) {
  const read = (value: string) => {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("Invalid reminder limit.");
    return parsed;
  };
  return {
    networkDailyLimit: read(env.REMINDERS_NETWORK_DAILY_LIMIT),
    maxSubscriptions: read(env.REMINDERS_MAX_SUBSCRIPTIONS),
  };
}

// Friendly and without guilt: no streaks, no "you missed".
const COPY: Record<"es" | "en", Omit<ReminderPushMessage, "url">> = {
  en: { title: "A few cards?", body: "Your Chinese is ready when you are." },
  es: { title: "¿Unas cartas?", body: "Cuando quieras, seguimos con tu chino." },
};

// Sent once, right after opting in. Seeing it is the proof that reminders reach the device.
const TEST_COPY: typeof COPY = {
  en: { title: "Reminders are on", body: "This is how they’ll arrive." },
  es: { title: "Recordatorios activados", body: "Así te llegarán." },
};

export function testMessage(locale: "es" | "en"): ReminderPushMessage {
  return { ...TEST_COPY[locale], url: `/study/${locale}/` };
}

export function reminderMessage(locale: "es" | "en"): ReminderPushMessage {
  return { ...COPY[locale], url: `/study/${locale}/` };
}

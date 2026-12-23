import { z } from "zod/mini";

// The contract between the study app and the Worker's /reminders routes:
//   PUT    /reminders          ReminderRequest        -> 204, creates or replaces by endpoint
//                               (no hour keeps the stored one, or 19:00 for a new device)
//   DELETE /reminders          ReminderCancellation   -> 204, also when nothing was stored
//   POST   /reminders/test     ReminderTest           -> ReminderTestResult once the push service took a
//                               notification for that stored device, 502 push-refused when it did not
//   DELETE /reminders/account  Firebase bearer token  -> 204, removes the account's devices
//   GET    /reminders/contract                        -> { version }, no Origin needed
// PUT accepts an optional Firebase bearer token so deleting an account can find
// every device that opted in. Guests send no token.

/**
 * Raise this whenever the site starts sending something an older Worker would reject. Pages
 * deploys only once the live Worker serves at least this version (scripts/validate_reminders_deployment.mjs),
 * because the request schema below rejects unknown fields. 2 added `hour`; 3 added POST /reminders/test.
 */
export const REMINDERS_CONTRACT_VERSION = 3;

export const REMINDER_FREQUENCIES = ["daily", "weekly"] as const;
export type ReminderFrequency = (typeof REMINDER_FREQUENCIES)[number];

const base64Url = (min: number, max: number) =>
  z.string().check(z.minLength(min), z.maxLength(max), z.regex(/^[A-Za-z0-9_-]+=*$/));
const endpoint = z.string().check(z.minLength(1), z.maxLength(2048));

export const reminderRequestSchema = z.strictObject({
  subscription: z.strictObject({
    endpoint,
    keys: z.strictObject({ p256dh: base64Url(86, 88), auth: base64Url(22, 24) }),
  }),
  frequency: z.enum(REMINDER_FREQUENCIES),
  timeZone: z.string().check(z.minLength(1), z.maxLength(64)),
  locale: z.enum(["es", "en"]),
  // Optional so versions of the app cached before the hour existed keep working.
  hour: z.optional(z.int().check(z.gte(0), z.lte(23))),
});

export const reminderCancellationSchema = z.strictObject({ endpoint });

/** Sent right after opting in, so the learner sees at once whether notifications reach this device. */
export const reminderTestSchema = z.strictObject({ endpoint });

export interface ReminderTestResult {
  /** When the first reminder is due, in milliseconds. */
  nextReminderAt: number;
}

export type ReminderRequest = z.infer<typeof reminderRequestSchema>;
export type ReminderCancellation = z.infer<typeof reminderCancellationSchema>;

/** The decrypted push message the service worker receives. */
export interface ReminderPushMessage {
  title: string;
  body: string;
  /** Same-origin path to open, e.g. /study/es/. */
  url: string;
}

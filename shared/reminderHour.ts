// The reminder hour, shared by the study app and the Worker. No dependencies, so the
// study page can show the chosen time without loading the request schemas.

/** Reminders arrive at this hour on the learner's own clock unless they choose another. */
export const DEFAULT_REMINDER_HOUR = 19;

/** Whole hours only, 0 to 23, which keeps the picker short. */
export function isReminderHour(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23;
}

/** "08:00": a 24 hour clock, the same in both locales. */
export function formatReminderHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

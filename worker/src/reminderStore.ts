import { DEFAULT_REMINDER_HOUR } from "../../shared/reminderHour";
import type { ReminderFrequency } from "../../shared/reminders";
import { firstReminder, movedReminder, nextReminder } from "./reminderSchedule";
import { pushAccepted } from "./webPush";

/** The part of the Durable Object SQL API this store uses. */
export interface Sql {
  exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] };
}

export interface StoredReminder {
  endpoint: string;
  p256dh: string;
  auth: string;
  frequency: ReminderFrequency;
  timeZone: string;
  locale: "es" | "en";
}

export interface ReminderWrite extends StoredReminder {
  /** Local hour, 0 to 23. Null keeps the stored hour, or the default for a new device. */
  hour: number | null;
  /** HMAC of the Firebase uid, only when a valid token came with the request. */
  owner: string | null;
  /** Keyed hash of the network address; the raw address is never stored. */
  networkKey: string;
}

export interface StoreLimits {
  networkDailyLimit: number;
  maxSubscriptions: number;
}

export type WriteResult = "stored" | "network-limit" | "full";

export interface RunSummary {
  sent: number;
  skipped: number;
  removed: number;
  failed: number;
}

/** A row more overdue than this is skipped, so an outage never pushes at night. */
export const MAX_OVERDUE_MS = 3 * 3600_000;
/** The free plan allows 50 subrequests per invocation. */
export const MAX_SENDS_PER_RUN = 40;
const SEND_CONCURRENCY = 8;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS reminders (
    endpoint TEXT PRIMARY KEY,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    frequency TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    locale TEXT NOT NULL,
    weekday INTEGER,
    next_send_at INTEGER NOT NULL,
    owner TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS reminders_next_send_at ON reminders (next_send_at)",
  "CREATE INDEX IF NOT EXISTS reminders_owner ON reminders (owner)",
  `CREATE TABLE IF NOT EXISTS write_counters (
    network_key TEXT PRIMARY KEY,
    day TEXT NOT NULL,
    count INTEGER NOT NULL
  )`,
];

/**
 * Columns added after the table went live. CREATE TABLE IF NOT EXISTS leaves an existing
 * table alone, so each is added here when missing, with a default that keeps old rows as they were.
 */
const ADDED_COLUMNS: Array<[name: string, definition: string]> = [
  ["hour", `INTEGER NOT NULL DEFAULT ${DEFAULT_REMINDER_HOUR}`],
];

function migrate(sql: Sql): void {
  for (const statement of SCHEMA) sql.exec(statement);
  const existing = new Set(sql.exec("PRAGMA table_info(reminders)").toArray().map((column) => column.name));
  for (const [name, definition] of ADDED_COLUMNS)
    if (!existing.has(name)) sql.exec(`ALTER TABLE reminders ADD COLUMN ${name} ${definition}`);
}

/** A stored device and when its next reminder is due. */
export interface DueReminder extends StoredReminder {
  nextSendAt: number;
}

interface Row extends DueReminder {
  hour: number;
  weekday: number | null;
}

function toRow(raw: Record<string, unknown>): Row {
  return {
    endpoint: raw.endpoint as string,
    p256dh: raw.p256dh as string,
    auth: raw.auth as string,
    frequency: raw.frequency as ReminderFrequency,
    timeZone: raw.time_zone as string,
    locale: raw.locale as "es" | "en",
    hour: raw.hour as number,
    weekday: raw.weekday as number | null,
    nextSendAt: raw.next_send_at as number,
  };
}

const COLUMNS =
  "endpoint, p256dh, auth, frequency, time_zone, locale, hour, weekday, next_send_at";

export class ReminderStore {
  constructor(
    private sql: Sql,
    private limits: StoreLimits,
    private now: () => number = Date.now,
  ) {
    migrate(sql);
  }

  private today(): string {
    return new Date(this.now()).toISOString().slice(0, 10);
  }

  private usedToday(networkKey: string): number {
    const row = this.sql
      .exec("SELECT count FROM write_counters WHERE network_key = ? AND day = ?", networkKey, this.today())
      .toArray()[0];
    return (row?.count as number | undefined) ?? 0;
  }

  private countRequest(networkKey: string): void {
    const today = this.today();
    this.sql.exec("DELETE FROM write_counters WHERE day < ?", today);
    this.sql.exec(
      `INSERT INTO write_counters (network_key, day, count) VALUES (?, ?, 1)
       ON CONFLICT (network_key) DO UPDATE SET count = count + 1`,
      networkKey,
      today,
    );
  }

  private find(endpoint: string): Row | undefined {
    return this.sql
      .exec(`SELECT ${COLUMNS} FROM reminders WHERE endpoint = ?`, endpoint)
      .toArray()
      .map(toRow)[0];
  }

  /** The stored device a test notification goes to. Counts against the same daily limit as a write. */
  claimTest(endpoint: string, networkKey: string): DueReminder | "network-limit" | "unknown" {
    if (this.usedToday(networkKey) >= this.limits.networkDailyLimit) return "network-limit";
    this.countRequest(networkKey);
    return this.find(endpoint) ?? "unknown";
  }

  /** Creates or replaces a subscription. Everything here is synchronous, so it is atomic. */
  put(write: ReminderWrite): WriteResult {
    const now = this.now();
    if (this.usedToday(write.networkKey) >= this.limits.networkDailyLimit) return "network-limit";
    const existing = this.find(write.endpoint);
    if (!existing && this.count() >= this.limits.maxSubscriptions) return "full";
    this.countRequest(write.networkKey);

    // Versions of the app from before the hour existed send none: keep what the learner chose.
    const hour = write.hour ?? existing?.hour ?? DEFAULT_REMINDER_HOUR;
    let schedule: { nextSendAt: number; weekday: number | null };
    if (!existing || existing.frequency !== write.frequency) {
      schedule = firstReminder(now, write.frequency, write.timeZone, hour);
    } else if (existing.hour !== hour) {
      // Checked before the zone: the app sends its current zone with every change of time.
      const scheduled = { at: existing.nextSendAt, timeZone: existing.timeZone };
      schedule = {
        nextSendAt: movedReminder(now, scheduled, write.frequency, existing.weekday, write.timeZone, hour),
        weekday: existing.weekday,
      };
    } else if (existing.timeZone !== write.timeZone) {
      schedule = {
        nextSendAt: nextReminder(now, write.frequency, existing.weekday, write.timeZone, hour),
        weekday: existing.weekday,
      };
    } else {
      // A refresh from the same browser must not push the next reminder back.
      schedule = { nextSendAt: existing.nextSendAt, weekday: existing.weekday };
    }
    this.sql.exec(
      `INSERT INTO reminders (${COLUMNS}, owner) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET
         p256dh = excluded.p256dh, auth = excluded.auth, frequency = excluded.frequency,
         time_zone = excluded.time_zone, locale = excluded.locale, hour = excluded.hour,
         weekday = excluded.weekday, next_send_at = excluded.next_send_at, owner = excluded.owner`,
      write.endpoint,
      write.p256dh,
      write.auth,
      write.frequency,
      write.timeZone,
      write.locale,
      hour,
      schedule.weekday,
      schedule.nextSendAt,
      write.owner,
    );
    return "stored";
  }

  cancel(endpoint: string): void {
    this.sql.exec("DELETE FROM reminders WHERE endpoint = ?", endpoint);
  }

  cancelOwner(owner: string): void {
    this.sql.exec("DELETE FROM reminders WHERE owner = ?", owner);
  }

  count(): number {
    return this.sql.exec("SELECT COUNT(*) AS total FROM reminders").toArray()[0].total as number;
  }

  /**
   * Sends what is due. Each row's next time is stored before its network call,
   * so a repeated or overlapping run can skip a reminder but never double it.
   * `send` resolves with the push service's HTTP status, or 0 when it gave none.
   */
  async processDue(send: (reminder: StoredReminder) => Promise<number>): Promise<RunSummary> {
    const summary: RunSummary = { sent: 0, skipped: 0, removed: 0, failed: 0 };
    const now = this.now();
    const due = this.sql
      .exec(
        `SELECT ${COLUMNS} FROM reminders WHERE next_send_at <= ? ORDER BY next_send_at LIMIT ?`,
        now,
        MAX_SENDS_PER_RUN,
      )
      .toArray()
      .map(toRow);

    const claimed: StoredReminder[] = [];
    for (const row of due) {
      let next: number;
      try {
        next = nextReminder(now, row.frequency, row.weekday, row.timeZone, row.hour);
      } catch {
        this.cancel(row.endpoint);
        summary.removed += 1;
        continue;
      }
      const won = this.sql
        .exec(
          "UPDATE reminders SET next_send_at = ? WHERE endpoint = ? AND next_send_at = ? RETURNING endpoint",
          next,
          row.endpoint,
          row.nextSendAt,
        )
        .toArray();
      if (won.length === 0) continue;
      if (now - row.nextSendAt > MAX_OVERDUE_MS) summary.skipped += 1;
      else claimed.push(row);
    }

    const queue = [...claimed];
    const worker = async () => {
      for (let reminder = queue.shift(); reminder; reminder = queue.shift()) {
        try {
          const status = await send(reminder);
          if (status === 404 || status === 410) {
            this.cancel(reminder.endpoint);
            summary.removed += 1;
          } else if (pushAccepted(status)) summary.sent += 1;
          else summary.failed += 1;
        } catch {
          summary.failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: SEND_CONCURRENCY }, worker));
    return summary;
  }
}

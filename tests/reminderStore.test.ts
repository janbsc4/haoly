// @vitest-environment node
import { DatabaseSync } from "node:sqlite";
import { MAX_SENDS_PER_RUN, ReminderStore, type ReminderWrite, type Sql } from "../worker/src/reminderStore";

function sqlite(): { sql: Sql; db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  const sql: Sql = {
    exec(query, ...bindings) {
      const statement = db.prepare(query);
      const reads = /^\s*(select|pragma)/i.test(query) || /returning/i.test(query);
      const rows = reads ? (statement.all(...(bindings as never[])) as Record<string, unknown>[]) : [];
      if (!reads) statement.run(...(bindings as never[]));
      return { toArray: () => rows };
    },
  };
  return { sql, db };
}

const MAY_13 = Date.parse("2026-05-13T13:00:00Z"); // 09:00 Wednesday in New York
const HOUR = 3600_000;
let clock = MAY_13;
let db: DatabaseSync;
let store: ReminderStore;
const network = "a".repeat(64);
const owner = "b".repeat(64);

function write(name: string, overrides: Partial<ReminderWrite> = {}): ReminderWrite {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    p256dh: "p",
    auth: "a",
    frequency: "daily",
    timeZone: "America/New_York",
    locale: "en",
    hour: null,
    owner: null,
    networkKey: network,
    ...overrides,
  };
}
const nextSend = (name: string) =>
  db.prepare("SELECT next_send_at AS t FROM reminders WHERE endpoint LIKE ?").get(`%${name}`) as { t: number } | undefined;
const rows = () => (db.prepare("SELECT COUNT(*) AS n FROM reminders").get() as { n: number }).n;

beforeEach(() => {
  clock = MAY_13;
  const made = sqlite();
  db = made.db;
  store = new ReminderStore(made.sql, { networkDailyLimit: 100, maxSubscriptions: 1000 }, () => clock);
});

describe("storing subscriptions", () => {
  it("schedules a new daily opt-in for 19:00 the same day while that is still ahead", () => {
    expect(store.put(write("a"))).toBe("stored");
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-13T23:00:00.000Z");
  });

  it("leaves a reminder already stored for tomorrow alone when the app refreshes the device", () => {
    // What a device stored before same-day first reminders existed looks like: opted in at 09:00, due the next day.
    store.put(write("a"));
    const tomorrow = Date.parse("2026-05-14T23:00:00Z");
    db.prepare("UPDATE reminders SET next_send_at = ?").run(tomorrow);
    clock += HOUR;
    store.put(write("a", { hour: 19, locale: "es" }));
    expect(nextSend("a")!.t).toBe(tomorrow);
  });

  it("keeps the existing schedule when the same settings arrive again (a refresh)", () => {
    store.put(write("a"));
    const before = nextSend("a")!.t;
    clock += 3 * HOUR;
    store.put(write("a", { p256dh: "renewed", locale: "es" }));
    expect(nextSend("a")!.t).toBe(before);
    expect(db.prepare("SELECT p256dh, locale FROM reminders").get()).toMatchObject({ p256dh: "renewed", locale: "es" });
  });

  it("recomputes when the frequency changes", () => {
    store.put(write("a"));
    clock += 11 * HOUR; // 20:00, after today's reminder
    store.put(write("a", { frequency: "weekly" }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-20T23:00:00.000Z");
    expect(db.prepare("SELECT weekday FROM reminders").get()).toEqual({ weekday: 3 });
  });

  it("recomputes for a new time zone and keeps the weekly weekday", () => {
    store.put(write("a", { frequency: "weekly" })); // Wednesday
    clock += 24 * HOUR; // Thursday morning in New York, now travelling
    store.put(write("a", { frequency: "weekly", timeZone: "Asia/Tokyo" }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-20T10:00:00.000Z"); // Wed 19:00 Tokyo
    expect(db.prepare("SELECT weekday, time_zone FROM reminders").get()).toEqual({ weekday: 3, time_zone: "Asia/Tokyo" });
  });

  it("stores the owner only when given, and replaces it on each write", () => {
    store.put(write("a", { owner }));
    expect(db.prepare("SELECT owner FROM reminders").get()).toEqual({ owner });
    store.put(write("a"));
    expect(db.prepare("SELECT owner FROM reminders").get()).toEqual({ owner: null });
  });

  it("stores no more than the subscription's own settings", () => {
    store.put(write("a"));
    const columns = (db.prepare("PRAGMA table_info(reminders)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual([
      "endpoint", "p256dh", "auth", "frequency", "time_zone", "locale", "weekday", "next_send_at", "owner", "hour",
    ]);
  });
});

const hourOf = (name: string) =>
  (db.prepare("SELECT hour FROM reminders WHERE endpoint LIKE ?").get(`%${name}`) as { hour: number }).hour;

describe("the chosen hour", () => {
  it("schedules a new opt-in at the chosen hour the next day once it has passed", () => {
    store.put(write("a", { hour: 8 }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-14T12:00:00.000Z"); // Thu 08:00 New York
    expect(hourOf("a")).toBe(8);
  });

  it("uses 19:00 for a new device that sends no hour", () => {
    store.put(write("a"));
    expect(hourOf("a")).toBe(19);
  });

  it("keeps the stored hour and schedule when a cached app sends none", () => {
    store.put(write("a", { hour: 8 }));
    const before = nextSend("a")!.t;
    clock += 3 * HOUR;
    store.put(write("a", { p256dh: "renewed" }));
    expect(hourOf("a")).toBe(8);
    expect(nextSend("a")!.t).toBe(before);
  });

  it("moves only the time of the scheduled reminder when the hour changes", () => {
    clock += 11 * HOUR;
    store.put(write("a")); // Wednesday 20:00, first reminder Thursday 19:00
    clock += 10 * 60_000;
    store.put(write("a", { hour: 21 }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-15T01:00:00.000Z"); // Thu 21:00, not tonight
    expect(hourOf("a")).toBe(21);
  });

  it("never moves to an earlier day when a new zone comes with the new hour", () => {
    clock += 11 * HOUR;
    store.put(write("a")); // Wednesday 20:00 New York, first reminder Thursday 19:00
    clock += 10 * 60_000;
    store.put(write("a", { hour: 20, timeZone: "Europe/Madrid" }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-14T18:00:00.000Z"); // Thu 20:00 Madrid
  });

  it("keeps a weekly reminder on its weekday when the hour changes", () => {
    store.put(write("a", { frequency: "weekly" })); // Wednesday
    clock += 24 * HOUR;
    store.put(write("a", { frequency: "weekly", hour: 8 }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-20T12:00:00.000Z"); // Wed 08:00
    expect(db.prepare("SELECT weekday FROM reminders").get()).toEqual({ weekday: 3 });
  });

  it("keeps the hour when the frequency or time zone changes", () => {
    store.put(write("a", { hour: 8 }));
    store.put(write("a", { frequency: "weekly" }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-20T12:00:00.000Z"); // Wed 08:00 New York
    store.put(write("a", { frequency: "weekly", timeZone: "Asia/Tokyo" }));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-19T23:00:00.000Z"); // Wed 08:00 Tokyo
  });

  it("sends each reminder at its own hour", async () => {
    store.put(write("a", { hour: 8 }));
    clock = nextSend("a")!.t + 60_000;
    expect((await store.processDue(async () => 201)).sent).toBe(1);
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-15T12:00:00.000Z"); // Fri 08:00
  });
});

describe("rows stored before the hour existed", () => {
  function legacyDatabase() {
    const made = sqlite();
    made.db.exec(`CREATE TABLE reminders (
      endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, frequency TEXT NOT NULL,
      time_zone TEXT NOT NULL, locale TEXT NOT NULL, weekday INTEGER, next_send_at INTEGER NOT NULL, owner TEXT
    )`);
    made.db.prepare("INSERT INTO reminders VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      "https://fcm.googleapis.com/fcm/send/old", "p", "a", "daily", "America/New_York", "en", null,
      Date.parse("2026-05-14T23:00:00Z"), null,
    );
    return made;
  }

  it("gain the hour column at 19:00 and keep their schedule", async () => {
    const made = legacyDatabase();
    db = made.db;
    store = new ReminderStore(made.sql, { networkDailyLimit: 100, maxSubscriptions: 1000 }, () => clock);
    expect(hourOf("old")).toBe(19);
    clock = Date.parse("2026-05-14T23:01:00Z");
    expect((await store.processDue(async () => 201)).sent).toBe(1);
    expect(new Date(nextSend("old")!.t).toISOString()).toBe("2026-05-15T23:00:00.000Z"); // Fri 19:00
  });

  it("migrate once: starting again changes nothing", () => {
    const made = legacyDatabase();
    db = made.db;
    new ReminderStore(made.sql, { networkDailyLimit: 100, maxSubscriptions: 1000 }, () => clock);
    store = new ReminderStore(made.sql, { networkDailyLimit: 100, maxSubscriptions: 1000 }, () => clock);
    expect(hourOf("old")).toBe(19);
    expect(rows()).toBe(1);
  });
});

describe("limits", () => {
  it("refuses writes past the daily network limit, resets the next day, and purges old counters", () => {
    const made = sqlite();
    db = made.db;
    store = new ReminderStore(made.sql, { networkDailyLimit: 2, maxSubscriptions: 1000 }, () => clock);
    expect(store.put(write("a"))).toBe("stored");
    expect(store.put(write("b"))).toBe("stored");
    expect(store.put(write("c"))).toBe("network-limit");
    expect(store.put(write("d", { networkKey: "c".repeat(64) }))).toBe("stored");
    clock += 24 * HOUR;
    expect(store.put(write("c"))).toBe("stored");
    expect(db.prepare("SELECT COUNT(*) AS n FROM write_counters").get()).toEqual({ n: 1 });
  });

  it("still cancels when the write limit is reached", () => {
    const made = sqlite();
    db = made.db;
    store = new ReminderStore(made.sql, { networkDailyLimit: 1, maxSubscriptions: 1000 }, () => clock);
    store.put(write("a"));
    expect(store.put(write("a"))).toBe("network-limit");
    store.cancel(write("a").endpoint);
    expect(rows()).toBe(0);
  });

  it("caps stored subscriptions but still lets existing ones refresh", () => {
    const made = sqlite();
    db = made.db;
    store = new ReminderStore(made.sql, { networkDailyLimit: 100, maxSubscriptions: 2 }, () => clock);
    store.put(write("a"));
    store.put(write("b"));
    expect(store.put(write("c"))).toBe("full");
    expect(store.put(write("a"))).toBe("stored");
    expect(rows()).toBe(2);
  });
});

describe("cancelling", () => {
  it("deletes one subscription by endpoint, also when nothing is stored", () => {
    store.put(write("a"));
    store.put(write("b"));
    store.cancel(write("a").endpoint);
    store.cancel("https://fcm.googleapis.com/fcm/send/unknown");
    expect(rows()).toBe(1);
  });

  it("deletes every device of an owner and nobody else's", () => {
    store.put(write("a", { owner }));
    store.put(write("b", { owner }));
    store.put(write("c", { owner: "d".repeat(64) }));
    store.put(write("d"));
    store.cancelOwner(owner);
    expect(rows()).toBe(2);
  });
});

describe("sending due reminders", () => {
  const due = () => {
    store.put(write("a"));
    clock = nextSend("a")!.t + 60_000; // one minute after 19:00
  };

  it("sends once, and a repeated or overlapping run sends nothing more", async () => {
    due();
    const send = vi.fn().mockResolvedValue(201);
    const [first, second] = await Promise.all([store.processDue(send), store.processDue(send)]);
    expect(first.sent + second.sent).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect((await store.processDue(send)).sent).toBe(0);
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-14T23:00:00.000Z");
  });

  it("stores the next time before the network call, so a crash cannot cause a duplicate", async () => {
    due();
    const claimed = nextSend("a")!.t;
    let during = 0;
    await store.processDue(async () => {
      during = nextSend("a")!.t;
      throw new Error("worker evicted");
    });
    expect(during).toBeGreaterThan(claimed);
  });

  it("skips a reminder more than three hours late without sending", async () => {
    store.put(write("a"));
    clock = nextSend("a")!.t + 3 * HOUR + 1;
    const send = vi.fn().mockResolvedValue(201);
    expect(await store.processDue(send)).toMatchObject({ sent: 0, skipped: 1 });
    expect(send).not.toHaveBeenCalled();
    expect(nextSend("a")!.t).toBeGreaterThan(clock);
  });

  it("still sends a reminder that is just under three hours late", async () => {
    store.put(write("a"));
    clock = nextSend("a")!.t + 3 * HOUR;
    expect((await store.processDue(vi.fn().mockResolvedValue(201))).sent).toBe(1);
  });

  it.each([404, 410])("deletes a subscription the push service reports gone (%i)", async (status) => {
    due();
    expect(await store.processDue(vi.fn().mockResolvedValue(status))).toMatchObject({ removed: 1 });
    expect(rows()).toBe(0);
  });

  it.each([400, 413, 429, 500, 503])("keeps a subscription after a transient failure (%i) for its next time", async (status) => {
    due();
    expect(await store.processDue(vi.fn().mockResolvedValue(status))).toMatchObject({ failed: 1 });
    expect(rows()).toBe(1);
    expect(nextSend("a")!.t).toBeGreaterThan(clock);
  });

  it("lets one failing endpoint, even a throwing one, leave the rest of the batch untouched", async () => {
    for (const name of ["a", "b", "c", "d"]) store.put(write(name));
    clock = nextSend("a")!.t + 60_000;
    const sent: string[] = [];
    const summary = await store.processDue(async ({ endpoint }) => {
      if (endpoint.endsWith("/a")) throw new Error("timeout");
      if (endpoint.endsWith("/b")) return 410;
      sent.push(endpoint);
      return 201;
    });
    expect(summary).toEqual({ sent: 2, skipped: 0, removed: 1, failed: 1 });
    expect(sent).toHaveLength(2);
    expect(rows()).toBe(3);
  });

  it("sends at most 40 per run and leaves the rest for the next run", async () => {
    for (let i = 0; i < 55; i += 1) store.put(write(`n${i}`, { networkKey: String(i % 50).padStart(64, "0") }));
    clock = nextSend("n0")!.t + 60_000;
    const send = vi.fn().mockResolvedValue(201);
    expect((await store.processDue(send)).sent).toBe(MAX_SENDS_PER_RUN);
    expect((await store.processDue(send)).sent).toBe(15);
  });

  it("sends weekly reminders a week apart on the same weekday", async () => {
    store.put(write("a", { frequency: "weekly" }));
    clock = nextSend("a")!.t + 60_000;
    await store.processDue(vi.fn().mockResolvedValue(201));
    expect(new Date(nextSend("a")!.t).toISOString()).toBe("2026-05-20T23:00:00.000Z");
  });

  it("does not send reminders that are not yet due", async () => {
    store.put(write("a"));
    const send = vi.fn();
    await store.processDue(send);
    expect(send).not.toHaveBeenCalled();
  });
});

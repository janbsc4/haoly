// @vitest-environment node
import {
  canonicalTimeZone,
  firstReminder,
  movedReminder,
  nextReminder,
} from "../worker/src/reminderSchedule";

function local(instant: number, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short",
    }).formatToParts(instant).map((p) => [p.type, p.value]),
  );
  return `${parts.weekday} ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
const at = (iso: string) => Date.parse(iso);

describe("first reminder after opting in", () => {
  it.each([
    ["the same day when the hour is still ahead", "daily", "2026-05-13T13:00:00Z", "Wed 2026-05-13 19:00", null], // 09:00
    ["the same day a minute before the hour", "daily", "2026-05-13T22:59:00Z", "Wed 2026-05-13 19:00", null],
    ["the next day at the hour itself", "daily", "2026-05-13T23:00:00Z", "Thu 2026-05-14 19:00", null],
    ["the next day once the hour has passed", "daily", "2026-05-13T23:30:00Z", "Thu 2026-05-14 19:00", null],
    ["the same day when the hour is still ahead", "weekly", "2026-05-13T13:00:00Z", "Wed 2026-05-13 19:00", 3],
    ["a week later once the hour has passed", "weekly", "2026-05-13T23:30:00Z", "Wed 2026-05-20 19:00", 3],
  ] as const)("is %s (%s)", (_when, frequency, now, expected, weekday) => {
    const first = firstReminder(at(now), frequency, "America/New_York", 19);
    expect(local(first.nextSendAt, "America/New_York")).toBe(expected);
    expect(first.weekday).toBe(weekday);
  });

  it("uses the learner's date when it differs from UTC (just before and after midnight)", () => {
    // 23:30 Tokyo on Jun 10 is still 14:30Z on Jun 10; 23:30 in Los Angeles is Jun 11 06:30Z.
    expect(local(firstReminder(at("2026-06-10T14:30:00Z"), "daily", "Asia/Tokyo", 19).nextSendAt, "Asia/Tokyo"))
      .toBe("Thu 2026-06-11 19:00");
    expect(local(firstReminder(at("2026-06-11T06:30:00Z"), "daily", "America/Los_Angeles", 19).nextSendAt, "America/Los_Angeles"))
      .toBe("Thu 2026-06-11 19:00");
  });

  it("handles both sides of the date line", () => {
    const now = at("2026-06-10T10:30:00Z");
    // Kiritimati (UTC+14) is already Jun 11; Pago Pago (UTC-11) is still Jun 9, past 19:00.
    expect(local(firstReminder(now, "daily", "Pacific/Kiritimati", 19).nextSendAt, "Pacific/Kiritimati"))
      .toBe("Thu 2026-06-11 19:00");
    expect(local(firstReminder(now, "daily", "Pacific/Pago_Pago", 19).nextSendAt, "Pacific/Pago_Pago"))
      .toBe("Wed 2026-06-10 19:00");
  });

  it("supports half-hour and quarter-hour zones", () => {
    const now = at("2026-06-10T10:00:00Z");
    expect(new Date(firstReminder(now, "daily", "Asia/Kolkata", 19).nextSendAt).toISOString())
      .toBe("2026-06-10T13:30:00.000Z");
    expect(new Date(firstReminder(now, "daily", "Asia/Kathmandu", 19).nextSendAt).toISOString())
      .toBe("2026-06-10T13:15:00.000Z");
  });
});

describe("daylight saving changes", () => {
  it("keeps 19:00 local across the US spring-forward day, a 23 hour gap", () => {
    // Saturday 7 March 2026, the day before clocks jump in New York.
    const saturday = nextReminder(at("2026-03-07T12:00:00Z"), "daily", null, "America/New_York", 19);
    const sunday = nextReminder(saturday, "daily", null, "America/New_York", 19);
    expect(local(saturday, "America/New_York")).toBe("Sat 2026-03-07 19:00");
    expect(local(sunday, "America/New_York")).toBe("Sun 2026-03-08 19:00");
    expect(sunday - saturday).toBe(23 * 3600_000);
  });

  it("keeps 19:00 local across the US fall-back day, a 25 hour gap", () => {
    const saturday = nextReminder(at("2026-10-31T12:00:00Z"), "daily", null, "America/New_York", 19);
    const sunday = nextReminder(saturday, "daily", null, "America/New_York", 19);
    expect(local(sunday, "America/New_York")).toBe("Sun 2026-11-01 19:00");
    expect(sunday - saturday).toBe(25 * 3600_000);
  });

  it("follows the European dates, which differ from the US ones", () => {
    const before = nextReminder(at("2026-03-28T12:00:00Z"), "daily", null, "Europe/Madrid", 19);
    const after = nextReminder(before, "daily", null, "Europe/Madrid", 19);
    expect(after - before).toBe(23 * 3600_000);
    expect(local(after, "Europe/Madrid")).toBe("Sun 2026-03-29 19:00");
    const autumn = nextReminder(at("2026-10-24T12:00:00Z"), "daily", null, "Europe/Madrid", 19);
    expect(nextReminder(autumn, "daily", null, "Europe/Madrid", 19) - autumn).toBe(25 * 3600_000);
  });

  it("keeps a weekly reminder on its weekday through a change", () => {
    // Sunday 1 March 2026 in New York, a week before spring forward.
    const first = firstReminder(at("2026-03-01T15:00:00Z"), "weekly", "America/New_York", 19);
    expect(local(first.nextSendAt, "America/New_York")).toBe("Sun 2026-03-01 19:00");
    const second = nextReminder(first.nextSendAt, "weekly", first.weekday, "America/New_York", 19);
    expect(local(second, "America/New_York")).toBe("Sun 2026-03-08 19:00");
  });

  it.each([
    "UTC", "Asia/Tokyo", "America/New_York", "Europe/Madrid", "Asia/Kolkata", "Asia/Kathmandu",
    "Australia/Lord_Howe", "America/St_Johns", "America/Sao_Paulo", "Pacific/Kiritimati",
    "Pacific/Pago_Pago", "Pacific/Auckland", "Africa/Casablanca",
  ])("%s: every reminder in two years is at 19:00 local, one local day after the last", (zone) => {
    let current = firstReminder(at("2026-01-01T00:00:00Z"), "daily", zone, 19).nextSendAt;
    let previousDay = local(current, zone).slice(4, 14);
    for (let step = 0; step < 730; step += 1) {
      expect(local(current, zone).slice(15)).toBe("19:00");
      current = nextReminder(current, "daily", null, zone, 19);
      const day = local(current, zone).slice(4, 14);
      const days = (Date.parse(day) - Date.parse(previousDay)) / 86_400_000;
      expect(days).toBe(1);
      previousDay = day;
    }
  });
});

describe("next reminder", () => {
  it("is strictly after now, so a reminder due right now is not repeated", () => {
    const due = at("2026-05-14T23:00:00Z");
    expect(nextReminder(due, "daily", null, "America/New_York", 19) - due).toBe(24 * 3600_000);
  });

  it("changes the time zone while keeping the weekday", () => {
    // Wednesday 13 May, 12:00Z; the weekday chosen at opt-in was Friday (5).
    const next = nextReminder(at("2026-05-13T12:00:00Z"), "weekly", 5, "Asia/Tokyo", 19);
    expect(local(next, "Asia/Tokyo")).toBe("Fri 2026-05-15 19:00");
  });
});

describe("a chosen hour", () => {
  it("starts the next day when it has already passed at opt-in", () => {
    const first = firstReminder(at("2026-05-13T13:00:00Z"), "daily", "America/New_York", 8);
    expect(local(first.nextSendAt, "America/New_York")).toBe("Thu 2026-05-14 08:00");
  });

  it("keeps 08:00 local across the European spring and autumn changes", () => {
    // Saturday 06:00 in Madrid, the day before clocks change.
    const spring = nextReminder(at("2026-03-28T05:00:00Z"), "daily", null, "Europe/Madrid", 8);
    const springNext = nextReminder(spring, "daily", null, "Europe/Madrid", 8);
    expect(local(spring, "Europe/Madrid")).toBe("Sat 2026-03-28 08:00");
    expect(local(springNext, "Europe/Madrid")).toBe("Sun 2026-03-29 08:00");
    expect(springNext - spring).toBe(23 * 3600_000);
    const autumn = nextReminder(at("2026-10-24T04:00:00Z"), "daily", null, "Europe/Madrid", 8);
    const autumnNext = nextReminder(autumn, "daily", null, "Europe/Madrid", 8);
    expect(local(autumnNext, "Europe/Madrid")).toBe("Sun 2026-10-25 08:00");
    expect(autumnNext - autumn).toBe(25 * 3600_000);
  });

  it("sends at the first instant after an hour the clocks skip", () => {
    // Havana jumps from 00:00 to 01:00 on Sunday 8 March 2026.
    const skipped = nextReminder(at("2026-03-07T12:00:00Z"), "daily", null, "America/Havana", 0);
    expect(local(skipped, "America/Havana")).toBe("Sun 2026-03-08 01:00");
    // New York skips 02:00 on the same day.
    const newYork = nextReminder(at("2026-03-07T12:00:00Z"), "daily", null, "America/New_York", 2);
    expect(local(newYork, "America/New_York")).toBe("Sun 2026-03-08 03:00");
  });

  it("sends once, on the first pass, in an hour that repeats", () => {
    // New York repeats 01:00 on Sunday 1 November 2026.
    const first = nextReminder(at("2026-10-31T12:00:00Z"), "daily", null, "America/New_York", 1);
    expect(new Date(first).toISOString()).toBe("2026-11-01T05:00:00.000Z");
    expect(local(nextReminder(first, "daily", null, "America/New_York", 1), "America/New_York")).toBe("Mon 2026-11-02 01:00");
  });

  it.each(["America/New_York", "Europe/Madrid", "America/Havana", "America/Santiago", "Australia/Sydney", "Asia/Tokyo"])(
    "%s: every hour gets one reminder a local day for two years",
    (zone) => {
      for (const hour of [0, 2, 8, 23]) {
        let current = firstReminder(at("2026-01-01T00:00:00Z"), "daily", zone, hour).nextSendAt;
        let previousDay = local(current, zone).slice(4, 14);
        let shifted = 0;
        for (let step = 0; step < 730; step += 1) {
          const time = local(current, zone).slice(15);
          // Only a skipped hour may move, to the hour after it, about once a year.
          if (time !== `${String(hour).padStart(2, "0")}:00`) {
            expect(time).toBe(`${String(hour + 1).padStart(2, "0")}:00`);
            shifted += 1;
          }
          current = nextReminder(current, "daily", null, zone, hour);
          const day = local(current, zone).slice(4, 14);
          expect((Date.parse(day) - Date.parse(previousDay)) / 86_400_000).toBe(1);
          previousDay = day;
        }
        expect(shifted).toBeLessThanOrEqual(2);
      }
    },
  );
});

describe("moving a scheduled reminder to another hour", () => {
  const zone = "America/New_York";

  it("keeps the scheduled day when the new hour is still ahead", () => {
    // Opted in Wednesday 19:30; the first reminder is Thursday 19:00.
    const now = at("2026-05-13T23:30:00Z");
    const scheduled = firstReminder(now, "daily", zone, 19).nextSendAt;
    expect(local(movedReminder(now, { at: scheduled, timeZone: zone }, "daily", null, zone, 20), zone)).toBe("Thu 2026-05-14 20:00");
    expect(local(movedReminder(now, { at: scheduled, timeZone: zone }, "daily", null, zone, 8), zone)).toBe("Thu 2026-05-14 08:00");
  });

  it("moves to the next occurrence when the new hour has already passed on the scheduled day", () => {
    // Wednesday 10:00, today's 19:00 still to come; 08:00 has passed.
    const now = at("2026-05-13T14:00:00Z");
    const scheduled = at("2026-05-13T23:00:00Z");
    expect(local(movedReminder(now, { at: scheduled, timeZone: zone }, "daily", null, zone, 8), zone)).toBe("Thu 2026-05-14 08:00");
    expect(local(movedReminder(now, { at: scheduled, timeZone: zone }, "daily", null, zone, 12), zone)).toBe("Wed 2026-05-13 12:00");
  });

  it("never adds a second reminder on a day that already had one", () => {
    // Wednesday 19:30: today's reminder went out, the next is Thursday 19:00.
    const now = at("2026-05-13T23:30:00Z");
    const scheduled = at("2026-05-14T23:00:00Z");
    expect(local(movedReminder(now, { at: scheduled, timeZone: zone }, "daily", null, zone, 21), zone)).toBe("Thu 2026-05-14 21:00");
  });

  it("keeps the scheduled date when the time zone changes with the hour", () => {
    // Opted in Wednesday 19:30 in New York, then saves 20:00 with the phone already on Madrid time.
    const now = at("2026-05-13T23:30:00Z");
    const scheduled = { at: firstReminder(now, "daily", zone, 19).nextSendAt, timeZone: zone };
    expect(local(movedReminder(now, scheduled, "daily", null, "Europe/Madrid", 20), "Europe/Madrid")).toBe("Thu 2026-05-14 20:00");
  });

  it("keeps a weekly reminder on its weekday", () => {
    // Opted in Wednesday evening; on Thursday the learner picks 08:00.
    const first = firstReminder(at("2026-05-13T23:30:00Z"), "weekly", zone, 19);
    const moved = movedReminder(at("2026-05-14T13:00:00Z"), { at: first.nextSendAt, timeZone: zone }, "weekly", first.weekday, zone, 8);
    expect(local(moved, zone)).toBe("Wed 2026-05-20 08:00");
  });
});

describe("time zone names", () => {
  it.each(["Europe/Madrid", "UTC", "America/Argentina/Buenos_Aires", "Asia/Kolkata"])("accepts %s", (zone) => {
    expect(canonicalTimeZone(zone)).not.toBeNull();
  });
  it.each(["", "Mars/Olympus", "+05:30", "GMT+3 ", "../etc", "Europe/Madrid\n", "x".repeat(70)])(
    "rejects %j",
    (zone) => expect(canonicalTimeZone(zone)).toBeNull(),
  );
});

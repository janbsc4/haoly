// @vitest-environment node
import {
  canonicalTimeZone,
  firstReminder,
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
  it("is on the next local day for daily reminders, never the day of opting in", () => {
    // 09:00 in New York: today's 19:00 is still ahead, and still not used.
    const first = firstReminder(at("2026-05-13T13:00:00Z"), "daily", "America/New_York");
    expect(local(first.nextSendAt, "America/New_York")).toBe("Thu 2026-05-14 19:00");
    expect(first.weekday).toBeNull();
  });

  it("is a week later on the same weekday for weekly reminders", () => {
    const first = firstReminder(at("2026-05-13T13:00:00Z"), "weekly", "America/New_York");
    expect(local(first.nextSendAt, "America/New_York")).toBe("Wed 2026-05-20 19:00");
    expect(first.weekday).toBe(3);
  });

  it("uses the learner's date when it differs from UTC (just before and after midnight)", () => {
    // 23:30 Tokyo on Jun 10 is still 14:30Z on Jun 10; 23:30 in Los Angeles is Jun 11 06:30Z.
    expect(local(firstReminder(at("2026-06-10T14:30:00Z"), "daily", "Asia/Tokyo").nextSendAt, "Asia/Tokyo"))
      .toBe("Thu 2026-06-11 19:00");
    expect(local(firstReminder(at("2026-06-11T06:30:00Z"), "daily", "America/Los_Angeles").nextSendAt, "America/Los_Angeles"))
      .toBe("Thu 2026-06-11 19:00");
  });

  it("handles both sides of the date line", () => {
    const now = at("2026-06-10T10:30:00Z");
    // Kiritimati (UTC+14) is already Jun 11; Pago Pago (UTC-11) is still Jun 9.
    expect(local(firstReminder(now, "daily", "Pacific/Kiritimati").nextSendAt, "Pacific/Kiritimati"))
      .toBe("Fri 2026-06-12 19:00");
    expect(local(firstReminder(now, "daily", "Pacific/Pago_Pago").nextSendAt, "Pacific/Pago_Pago"))
      .toBe("Wed 2026-06-10 19:00");
  });

  it("supports half-hour and quarter-hour zones", () => {
    const now = at("2026-06-10T10:00:00Z");
    expect(new Date(firstReminder(now, "daily", "Asia/Kolkata").nextSendAt).toISOString())
      .toBe("2026-06-11T13:30:00.000Z");
    expect(new Date(firstReminder(now, "daily", "Asia/Kathmandu").nextSendAt).toISOString())
      .toBe("2026-06-11T13:15:00.000Z");
  });
});

describe("daylight saving changes", () => {
  it("keeps 19:00 local across the US spring-forward day, a 23 hour gap", () => {
    // Saturday 7 March 2026, the day before clocks jump in New York.
    const saturday = nextReminder(at("2026-03-07T12:00:00Z"), "daily", null, "America/New_York");
    const sunday = nextReminder(saturday, "daily", null, "America/New_York");
    expect(local(saturday, "America/New_York")).toBe("Sat 2026-03-07 19:00");
    expect(local(sunday, "America/New_York")).toBe("Sun 2026-03-08 19:00");
    expect(sunday - saturday).toBe(23 * 3600_000);
  });

  it("keeps 19:00 local across the US fall-back day, a 25 hour gap", () => {
    const saturday = nextReminder(at("2026-10-31T12:00:00Z"), "daily", null, "America/New_York");
    const sunday = nextReminder(saturday, "daily", null, "America/New_York");
    expect(local(sunday, "America/New_York")).toBe("Sun 2026-11-01 19:00");
    expect(sunday - saturday).toBe(25 * 3600_000);
  });

  it("follows the European dates, which differ from the US ones", () => {
    const before = nextReminder(at("2026-03-28T12:00:00Z"), "daily", null, "Europe/Madrid");
    const after = nextReminder(before, "daily", null, "Europe/Madrid");
    expect(after - before).toBe(23 * 3600_000);
    expect(local(after, "Europe/Madrid")).toBe("Sun 2026-03-29 19:00");
    const autumn = nextReminder(at("2026-10-24T12:00:00Z"), "daily", null, "Europe/Madrid");
    expect(nextReminder(autumn, "daily", null, "Europe/Madrid") - autumn).toBe(25 * 3600_000);
  });

  it("keeps a weekly reminder on its weekday through a change", () => {
    // Sunday 1 March 2026 in New York, a week before spring forward.
    const first = firstReminder(at("2026-03-01T15:00:00Z"), "weekly", "America/New_York");
    expect(local(first.nextSendAt, "America/New_York")).toBe("Sun 2026-03-08 19:00");
    const second = nextReminder(first.nextSendAt, "weekly", first.weekday, "America/New_York");
    expect(local(second, "America/New_York")).toBe("Sun 2026-03-15 19:00");
  });

  it.each([
    "UTC", "Asia/Tokyo", "America/New_York", "Europe/Madrid", "Asia/Kolkata", "Asia/Kathmandu",
    "Australia/Lord_Howe", "America/St_Johns", "America/Sao_Paulo", "Pacific/Kiritimati",
    "Pacific/Pago_Pago", "Pacific/Auckland", "Africa/Casablanca",
  ])("%s: every reminder in two years is at 19:00 local, one local day after the last", (zone) => {
    let current = firstReminder(at("2026-01-01T00:00:00Z"), "daily", zone).nextSendAt;
    let previousDay = local(current, zone).slice(4, 14);
    for (let step = 0; step < 730; step += 1) {
      expect(local(current, zone).slice(15)).toBe("19:00");
      current = nextReminder(current, "daily", null, zone);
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
    expect(nextReminder(due, "daily", null, "America/New_York") - due).toBe(24 * 3600_000);
  });

  it("changes the time zone while keeping the weekday", () => {
    // Wednesday 13 May, 12:00Z; the weekday chosen at opt-in was Friday (5).
    const next = nextReminder(at("2026-05-13T12:00:00Z"), "weekly", 5, "Asia/Tokyo");
    expect(local(next, "Asia/Tokyo")).toBe("Fri 2026-05-15 19:00");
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

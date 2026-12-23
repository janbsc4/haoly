// @vitest-environment node
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { DurableObjectState } from "@cloudflare/workers-types";
import { StudyReminders } from "../worker/src/studyReminders";
import { base64UrlEncode } from "../worker/src/webPush";

const p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const auth = "BTBZMqHH6r4Tts7J_aSIgg";
const endpoint = "https://web.push.apple.com/secret-device-address";
async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return {
    privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)).d as string,
    publicKey: base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
  };
}

/** The Durable Object with one daily device stored, two days later, when its reminder is due. */
async function withDueReminder(env: Record<string, string> = {}) {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (query: string, ...bindings: unknown[]) => {
    const rows = db.prepare(query).all(...(bindings as never[]));
    return { toArray: () => rows };
  } };
  const keys = await vapidKeys();
  const reminders = new StudyReminders({ storage: { sql } } as unknown as DurableObjectState, {
    REMINDERS_ENABLED: "true", VAPID_SUBJECT: "https://haoly.app", VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey,
    REMINDERS_NETWORK_DAILY_LIMIT: "20", REMINDERS_MAX_SUBSCRIPTIONS: "10", ...env,
  } as never);
  const post = (path: string, body?: unknown) =>
    reminders.fetch(new Request(`https://reminders${path}`, { method: "POST", body: JSON.stringify(body) }));
  await post("/put", { endpoint, p256dh, auth, frequency: "daily", timeZone: "UTC", locale: "en", owner: null, networkKey: "a".repeat(64) });
  db.prepare("UPDATE reminders SET next_send_at = ?").run(Date.now() - 1000);
  return { run: async () => (await post("/run")).json() };
}

describe("what a reminder run leaves in the logs", () => {
  const lines: string[] = [];
  const events = () => lines.map((line) => JSON.parse(line) as Record<string, unknown>);

  beforeEach(() => {
    lines.length = 0;
    for (const method of ["log", "warn"] as const)
      vi.spyOn(console, method).mockImplementation((line: string) => { lines.push(line); });
  });
  afterEach(() => {
    // Whatever happened, the device's address stays out.
    expect(lines.join()).not.toContain("secret-device-address");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("counts a delivered reminder", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 201 })));
    const { run } = await withDueReminder();
    expect(await run()).toEqual({ sent: 1, skipped: 0, removed: 0, failed: 0 });
    expect(events()).toEqual([{ event: "reminders-run", sent: 1, skipped: 0, removed: 0, failed: 0 }]);
  });

  it("names Apple's reason when it refuses one", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ reason: "VapidPkHashMismatch" }, { status: 403 })));
    const { run } = await withDueReminder();
    expect(await run()).toMatchObject({ failed: 1 });
    expect(events()[0]).toEqual({
      event: "push-refused", kind: "reminder", service: "web.push.apple.com", status: 403, reason: "VapidPkHashMismatch",
    });
  });

  it("shows a private key that does not match the public one, before anything is sent", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { run } = await withDueReminder({ VAPID_PRIVATE_KEY: (await vapidKeys()).privateKey });
    expect(await run()).toMatchObject({ failed: 1 });
    expect(events()[0]).toEqual({ event: "push-failed", kind: "reminder", service: "web.push.apple.com", error: "DataError" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps only the error's name when a request fails, since its message can quote the address", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError(`fetch failed: ${endpoint}`); }));
    const { run } = await withDueReminder();
    await run();
    expect(events()[0]).toMatchObject({ event: "push-failed", error: "TypeError" });
  });

  it("stays quiet when nothing is due", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 201 })));
    const { run } = await withDueReminder();
    await run();
    lines.length = 0;
    await run();
    expect(lines).toEqual([]);
  });
});

it("stores the Worker's own logs but never a record of each request", () => {
  const config = readFileSync("worker/wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
  expect((JSON.parse(config) as { observability: unknown }).observability).toEqual({
    enabled: true, logs: { enabled: true, invocation_logs: false },
  });
});

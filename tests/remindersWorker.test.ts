// @vitest-environment node
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { resolve } from "node:path";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { REMINDERS_CONTRACT_VERSION } from "../shared/reminders";
import { isAllowedPushEndpoint } from "../worker/src/reminders";
import { base64UrlEncode } from "../worker/src/webPush";

// The RFC 8291 example browser key: any valid P-256 point and 16 byte secret works.
const p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const auth = "BTBZMqHH6r4Tts7J_aSIgg";
const origin = "https://haoly.app";

let mf: Miniflare;
let signingKey: CryptoKey;
let jwk: JWK;
const provider = vi.fn();

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  signingKey = pair.privateKey;
  jwk = { ...(await exportJWK(pair.publicKey)), kid: "local-test" };
});

async function vapid() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  return {
    VAPID_PRIVATE_KEY: ((await crypto.subtle.exportKey("jwk", pair.privateKey)).d) as string,
    VAPID_PUBLIC_KEY: base64UrlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
  };
}

async function start(bindings: Record<string, string> = {}) {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      scriptPath: resolve("worker/dist/index.js"),
      compatibilityDate: "2026-09-23",
      durableObjects: {
        CHAT_QUOTA: { className: "ChatQuota", useSQLite: true },
        STUDY_REMINDERS: { className: "StudyReminders", useSQLite: true },
      },
      bindings: {
        CHAT_USER_DAILY_LIMIT: "6",
        CHAT_GUEST_TOTAL_LIMIT: "3",
        CHAT_GUEST_IP_DAILY_LIMIT: "4",
        CHAT_GLOBAL_DAILY_LIMIT: "50",
        CHAT_GLOBAL_MONTHLY_LIMIT: "3000",
        FIREBASE_PROJECT_ID: "local-test",
        ALLOWED_ORIGIN: origin,
        CHAT_ENABLED: "true",
        CHAT_MODEL: "mimo-v2.6-flash",
        OPENROUTER_API_KEY: "test-key",
        REMINDERS_ENABLED: "true",
        VAPID_SUBJECT: "https://haoly.app",
        REMINDERS_NETWORK_DAILY_LIMIT: "50",
        REMINDERS_MAX_SUBSCRIPTIONS: "1000",
        ...(await vapid()),
        ...bindings,
      },
      outboundService: async (request) => {
        if (request.url.startsWith("https://www.googleapis.com/service_accounts/")) return Response.json({ keys: [jwk] });
        return (await provider(request)) as Response;
      },
    }),
  );
}

beforeEach(() => {
  provider.mockReset();
  provider.mockImplementation(async () =>
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify({
        chinese: "你好", pinyin: "Nǐ hǎo", meaning: "Hello", feedback: "", naturalness: null, hint: "你好", practicedCardIds: [],
      }) } }],
    }),
  );
});
afterEach(async () => {
  await mf?.dispose();
  mf = undefined as unknown as Miniflare;
});

function token(claims: { uid?: string; provider?: string; emailVerified?: boolean } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    sub: claims.uid ?? "alice",
    aud: "local-test",
    iss: "https://securetoken.google.com/local-test",
    iat: now,
    exp: now + 300,
    auth_time: now,
    ...(claims.emailVerified === undefined ? {} : { email_verified: claims.emailVerified }),
    firebase: { sign_in_provider: claims.provider ?? "google.com" },
  }).setProtectedHeader({ alg: "RS256", kid: "local-test" }).sign(signingKey);
}

let counter = 0;
const subscription = (host = "fcm.googleapis.com") => ({
  endpoint: `https://${host}/fcm/send/device-${(counter += 1)}`,
  keys: { p256dh, auth },
});
const body = (overrides: Record<string, unknown> = {}) => ({
  subscription: subscription(),
  frequency: "daily",
  timeZone: "Europe/Madrid",
  locale: "es",
  ...overrides,
});

function put(payload: unknown, headers: Record<string, string> = {}, ip = "203.0.113.5") {
  return mf.dispatchFetch("https://lei.example/reminders", {
    method: "PUT",
    headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": ip, ...headers },
    body: JSON.stringify(payload),
  });
}
function remove(path: string, payload?: unknown, headers: Record<string, string> = {}) {
  return mf.dispatchFetch(`https://lei.example${path}`, {
    method: "DELETE",
    headers: { Origin: origin, "Content-Type": "application/json", ...headers },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}
const errorCode = async (response: { json(): Promise<unknown> }) => ((await response.json()) as { error: { code: string } }).error.code;

describe("push service allowlist", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://jmt17.google.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-par02p.notify.windows.com/?token=abc",
  ])("accepts %s", (endpoint) => expect(isAllowedPushEndpoint(endpoint)).toBe(true));

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com.evil.test/abc",
    "https://evilfcm.googleapis.com/abc",
    "https://evil.test/fcm.googleapis.com",
    "https://fcm.googleapis.com@evil.test/abc",
    "https://user:pw@fcm.googleapis.com/abc",
    "https://fcm.googleapis.com:8443/abc",
    "https://fcm.googleapis.com./abc",
    "https://google.com/abc",
    "https://www.google.com/abc",
    "https://jmt17.google.com.evil.test/abc",
    "https://xjmt17.google.com/abc",
    "https://other.google.com/abc",
    "https://push.services.mozilla.com/abc",
    "https://evilpush.services.mozilla.com/abc",
    "https://x.push.apple.com.evil.test/abc",
    "https://127.0.0.1/abc",
    "https://localhost/abc",
    "not a url",
    "",
  ])("rejects %j", (endpoint) => expect(isAllowedPushEndpoint(endpoint)).toBe(false));
});

describe("PUT /reminders", () => {
  beforeEach(() => start());

  it("stores a valid subscription, for a guest and for a signed-in learner", async () => {
    expect((await put(body())).status).toBe(204);
    expect((await put(body(), { Authorization: `Bearer ${await token()}` })).status).toBe(204);
  });

  it("accepts a whole local hour, and keeps accepting requests without one from cached apps", async () => {
    const device = subscription();
    expect((await put(body({ subscription: device, hour: 8 }))).status).toBe(204);
    expect((await put(body({ subscription: device }))).status).toBe(204);
    expect((await put(body({ hour: 0 }))).status).toBe(204);
    expect((await put(body({ hour: 23 }))).status).toBe(204);
  });

  it("stores a device in the Durable Object even when a Worker from before the hour sends none", async () => {
    const stub = (await mf.getDurableObjectNamespace("STUDY_REMINDERS")).getByName("global");
    const response = await stub.fetch("https://reminders/put", {
      method: "POST",
      body: JSON.stringify({
        endpoint: subscription().endpoint, p256dh, auth, frequency: "daily", timeZone: "Europe/Madrid",
        locale: "es", owner: null, networkKey: "c".repeat(64),
      }),
    });
    expect(response.status).toBe(204);
  });

  it("serves its contract version without an Origin, for the Pages deploy check", async () => {
    const response = await mf.dispatchFetch("https://lei.example/reminders/contract");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ version: REMINDERS_CONTRACT_VERSION });
    expect((await mf.dispatchFetch("https://lei.example/reminders/contract", { method: "PUT" })).status).toBe(405);
  });

  it("answers the browser's preflight for PUT, DELETE and POST", async () => {
    const response = await mf.dispatchFetch("https://lei.example/reminders", { method: "OPTIONS", headers: { Origin: origin } });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("PUT, DELETE, POST");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  });

  it.each([{}, { Origin: "https://evil.test" }])("rejects a request without the allowed origin (%j)", async (headers) => {
    const response = await mf.dispatchFetch("https://lei.example/reminders", {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body()),
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it.each([
    ["an endpoint on another host", body({ subscription: subscription("evil.test") })],
    ["a look-alike host", body({ subscription: subscription("fcm.googleapis.com.evil.test") })],
    ["an unknown time zone", body({ timeZone: "Mars/Olympus" })],
    ["an offset instead of a zone", body({ timeZone: "+02:00" })],
    ["an unknown frequency", body({ frequency: "hourly" })],
    ["an unknown locale", body({ locale: "fr" })],
    ["an extra field", body({ name: "Ana" })],
    ["an hour past 23", body({ hour: 24 })],
    ["a negative hour", body({ hour: -1 })],
    ["a half hour", body({ hour: 7.5 })],
    ["an hour as text", body({ hour: "08" })],
    ["a key that is not on the curve", body({ subscription: { ...subscription(), keys: { p256dh: "A".repeat(87), auth } } })],
    ["a wrong-sized auth secret", body({ subscription: { ...subscription(), keys: { p256dh, auth: "A".repeat(30) } } })],
  ])("rejects %s with 400", async (_name, payload) => {
    const response = await put(payload);
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("invalid-argument");
  });

  it("rejects bodies over 8 KiB, malformed JSON, and other content types", async () => {
    expect((await put(body({ pad: "x".repeat(9000) }))).status).toBe(400);
    expect((await put(body(), { "Content-Type": "text/plain" })).status).toBe(400);
    const broken = await mf.dispatchFetch("https://lei.example/reminders", {
      method: "PUT", headers: { Origin: origin, "Content-Type": "application/json" }, body: "{",
    });
    expect(broken.status).toBe(400);
  });

  it("rejects an invalid bearer token with 401 instead of storing it as a guest", async () => {
    const response = await put(body(), { Authorization: "Bearer not-a-token" });
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe("unauthenticated");
  });

  it("does not require a verified email", async () => {
    const unverified = await token({ provider: "password", emailVerified: false });
    expect((await put(body(), { Authorization: `Bearer ${unverified}` })).status).toBe(204);
  });

  it("rejects other methods", async () => {
    const response = await mf.dispatchFetch("https://lei.example/reminders", { method: "GET", headers: { Origin: origin } });
    expect(response.status).toBe(405);
  });
});

describe("POST /reminders/test", () => {
  const test = (endpoint: string, headers: Record<string, string> = {}) => mf.dispatchFetch("https://lei.example/reminders/test", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.5", ...headers },
    body: JSON.stringify({ endpoint }),
  });

  it("notifies a stored device at once and says when its first reminder is due", async () => {
    await start();
    provider.mockImplementation(async () => new Response(null, { status: 201 }));
    const device = subscription("web.push.apple.com");
    await put(body({ subscription: device }));
    const response = await test(device.endpoint);
    expect(response.status).toBe(200);
    const { nextReminderAt } = (await response.json()) as { nextReminderAt: number };
    expect(nextReminderAt).toBeGreaterThan(Date.now());
    expect(provider).toHaveBeenCalledOnce();
    expect((provider.mock.calls[0][0] as Request).url).toBe(device.endpoint);
  });

  it("answers push-refused when the push service does not take the message", async () => {
    await start();
    provider.mockImplementation(async () => Response.json({ reason: "BadJwtToken" }, { status: 403 }));
    const device = subscription("web.push.apple.com");
    await put(body({ subscription: device }));
    const response = await test(device.endpoint);
    expect(response.status).toBe(502);
    expect(await errorCode(response)).toBe("push-refused");
  });

  it("answers push-refused when the private key does not belong to the public one", async () => {
    await start({ VAPID_PRIVATE_KEY: (await vapid()).VAPID_PRIVATE_KEY });
    const device = subscription("web.push.apple.com");
    expect((await put(body({ subscription: device }))).status).toBe(204);
    expect((await test(device.endpoint)).status).toBe(502);
    expect(provider).not.toHaveBeenCalled();
  });

  it("never sends to an endpoint that is not stored, or for another origin", async () => {
    await start();
    expect((await test(subscription().endpoint)).status).toBe(404);
    expect((await test(subscription().endpoint, { Origin: "https://evil.test" })).status).toBe(403);
    expect(provider).not.toHaveBeenCalled();
  });

  it("shares the daily limit per network with writes", async () => {
    await start({ REMINDERS_NETWORK_DAILY_LIMIT: "2" });
    provider.mockImplementation(async () => new Response(null, { status: 201 }));
    const device = subscription();
    await put(body({ subscription: device }));
    expect((await test(device.endpoint)).status).toBe(200);
    expect((await test(device.endpoint)).status).toBe(429);
    expect(provider).toHaveBeenCalledOnce();
  });

  it("accepts only POST", async () => {
    await start();
    expect((await remove("/reminders/test", { endpoint: "x" })).status).toBe(405);
  });
});

describe("limits", () => {
  it("limits writes per network, keeps other networks working, and lets cancelling through", async () => {
    await start({ REMINDERS_NETWORK_DAILY_LIMIT: "2" });
    const first = body();
    expect((await put(first)).status).toBe(204);
    expect((await put(body())).status).toBe(204);
    const limited = await put(body());
    expect(limited.status).toBe(429);
    expect(await errorCode(limited)).toBe("resource-exhausted");
    expect((await put(body(), {}, "198.51.100.7")).status).toBe(204);
    expect((await remove("/reminders", { endpoint: first.subscription.endpoint })).status).toBe(204);
  });

  it("caps stored subscriptions with 503 and frees room when one is cancelled", async () => {
    await start({ REMINDERS_MAX_SUBSCRIPTIONS: "2" });
    const a = body();
    expect((await put(a)).status).toBe(204);
    expect((await put(body())).status).toBe(204);
    expect((await put(body())).status).toBe(503);
    expect((await put(a)).status).toBe(204);
    await remove("/reminders", { endpoint: a.subscription.endpoint });
    expect((await put(body())).status).toBe(204);
  });
});

describe("DELETE", () => {
  beforeEach(() => start({ REMINDERS_MAX_SUBSCRIPTIONS: "3" }));

  it("cancels by endpoint, without a token, and also when nothing is stored", async () => {
    const a = body();
    await put(a);
    await put(body());
    await put(body());
    expect((await put(body())).status).toBe(503); // full
    expect((await remove("/reminders", { endpoint: a.subscription.endpoint })).status).toBe(204);
    expect((await remove("/reminders", { endpoint: "https://nothing.test/x" })).status).toBe(204);
    expect((await put(body())).status).toBe(204); // room again
  });

  it("rejects a cancellation with the wrong shape", async () => {
    expect((await remove("/reminders", { endpoint: "" })).status).toBe(400);
    expect((await remove("/reminders", { endpoint: "x", extra: 1 })).status).toBe(400);
  });

  it("removes every device of an account, and only that account's", async () => {
    const alice = { Authorization: `Bearer ${await token({ uid: "alice" })}` };
    const bob = { Authorization: `Bearer ${await token({ uid: "bob" })}` };
    await put(body(), alice);
    await put(body(), alice);
    await put(body(), bob);
    expect((await put(body())).status).toBe(503); // full: 3 stored
    expect((await remove("/reminders/account", undefined, alice)).status).toBe(204);
    expect((await put(body())).status).toBe(204);
    expect((await put(body())).status).toBe(204);
    expect((await put(body())).status).toBe(503); // bob's device is still stored
  });

  it("requires a valid token to remove an account's devices", async () => {
    expect((await remove("/reminders/account")).status).toBe(401);
    expect((await remove("/reminders/account", undefined, { Authorization: "Bearer junk" })).status).toBe(401);
    const elsewhere = await mf.dispatchFetch("https://lei.example/reminders/account", {
      method: "DELETE", headers: { Origin: "https://evil.test", Authorization: `Bearer ${await token()}` },
    });
    expect(elsewhere.status).toBe(403);
  });

  it("lets the Mac app, which sends no Origin, remove an account's devices with a token", async () => {
    const fromApp = (headers: Record<string, string>) =>
      mf.dispatchFetch("https://lei.example/reminders/account", { method: "DELETE", headers });
    expect((await fromApp({ Authorization: `Bearer ${await token()}` })).status).toBe(204);
    expect((await fromApp({})).status).toBe(401);
  });
});

describe("when reminders are not switched on", () => {
  it.each([
    ["disabled", { REMINDERS_ENABLED: "false" }],
    ["missing public key", { VAPID_PUBLIC_KEY: "" }],
    ["missing private key", { VAPID_PRIVATE_KEY: "" }],
  ])("answers PUT with 503 unavailable (%s) while cancelling and /conversation keep working", async (_name, bindings) => {
    await start(bindings);
    const response = await put(body());
    expect(response.status).toBe(503);
    expect(await errorCode(response)).toBe("unavailable");
    expect((await remove("/reminders", { endpoint: "https://fcm.googleapis.com/x" })).status).toBe(204);
    expect((await remove("/reminders/account", undefined, { Authorization: `Bearer ${await token()}` })).status).toBe(204);
    const chat = await converse(await token());
    expect(chat.status).toBe(200);
  });

  it("runs the cron without sending anything", async () => {
    await start({ REMINDERS_ENABLED: "false" });
    await mf.getWorker().then((worker) => worker.scheduled({ cron: "*/5 * * * *" }));
    expect(provider).not.toHaveBeenCalled();
  });

  it("runs the cron with reminders on and nothing due", async () => {
    await start();
    await put(body());
    await mf.getWorker().then((worker) => worker.scheduled({ cron: "*/5 * * * *" }));
    expect(provider).not.toHaveBeenCalled();
  });
});

function converse(bearer: string) {
  return mf.dispatchFetch("https://lei.example/conversation", {
    method: "POST",
    headers: { Origin: origin, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      sessionId: crypto.randomUUID(), locale: "en", topic: "", progress: [],
      messages: [{ role: "user", content: "Hello" }],
    }),
  });
}

describe("verified email for Léi", () => {
  beforeEach(() => start());

  it("refuses an unverified password account before any quota or model call", async () => {
    const unverified = await token({ uid: "carol", provider: "password", emailVerified: false });
    for (const claim of [unverified, await token({ uid: "carol", provider: "password" })]) {
      const response = await converse(claim);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: { code: "email-unverified" } });
    }
    expect(provider).not.toHaveBeenCalled();
    // Nothing was spent: the verified account with the same uid still has the full allowance.
    const verified = await converse(await token({ uid: "carol", provider: "password", emailVerified: true }));
    expect(((await verified.json()) as { remaining: number }).remaining).toBe(5);
  });

  it("accepts a verified password account and a Google account", async () => {
    for (const claims of [
      { provider: "password", emailVerified: true },
      { provider: "google.com" },
      { provider: "google.com", emailVerified: false },
    ]) expect((await converse(await token({ uid: "dana", ...claims }))).status).toBe(200);
  });
});

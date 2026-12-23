import {
  reminderCancellationSchema,
  reminderRequestSchema,
  reminderTestSchema,
  type ReminderTestResult,
} from "../../shared/reminders";
import { verifyFirebaseToken } from "./auth";
import { keyedHash } from "./keyedHash";
import { readJsonBody } from "./readBody";
import { canonicalTimeZone } from "./reminderSchedule";
import { vapidConfig, type ReminderEnv } from "./reminderConfig";
import { importSubscriptionKey } from "./webPush";

const MAX_BODY_BYTES = 8 * 1024;

// Some Chrome builds hand out jmt17.google.com instead of fcm.googleapis.com, so
// that one exact host is allowed. A wildcard on google.com would be far too wide.
const EXACT_PUSH_HOSTS = new Set(["fcm.googleapis.com", "jmt17.google.com"]);
const PUSH_HOST_SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];

/** Only https URLs on a known push service, so the Worker cannot be aimed at arbitrary hosts. */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username || url.password) return false;
  return (
    EXACT_PUSH_HOSTS.has(url.hostname) ||
    PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
  );
}

export interface ReminderEnvWithApp extends ReminderEnv {
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGIN: string;
}

const OWNER_LABEL = "haoly-reminders-owner";
const NETWORK_LABEL = "haoly-reminders-network";

function bearerToken(request: Request): string | undefined {
  return request.headers.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
}

async function call(env: ReminderEnv, path: string, body: unknown) {
  const stub = env.STUDY_REMINDERS.get(env.STUDY_REMINDERS.idFromName("global"));
  return stub.fetch(`https://reminders${path}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Keyed hash of the caller's network for the daily limit, or null when Cloudflare sent no address. */
async function networkKeyOf(request: Request, privateKey: string): Promise<string | null> {
  const ip = request.headers.get("CF-Connecting-IP") ??
    (new URL(request.url).hostname === "localhost" ? "127.0.0.1" : null);
  return ip && ip.length <= 64 ? keyedHash(privateKey.trim(), NETWORK_LABEL, ip) : null;
}

export async function handleReminders(
  request: Request,
  env: ReminderEnvWithApp,
  headers: Record<string, string>,
  path: string,
): Promise<Response> {
  const error = (status: number, code: string) =>
    Response.json({ error: { code } }, { status, headers });
  const done = () => new Response(null, { status: 204, headers });

  const origin = request.headers.get("Origin");
  // Deleting an account from the Mac app, which sends no Origin, also ends its
  // web reminders. The token that route requires proves who is asking.
  const fromNativeApp = origin === null && path === "/reminders/account";
  if (origin !== env.ALLOWED_ORIGIN && !fromNativeApp) return error(403, "permission-denied");
  if (!["/reminders", "/reminders/account", "/reminders/test"].includes(path)) return error(404, "not-found");
  if (request.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        "Access-Control-Allow-Methods": "PUT, DELETE, POST",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Max-Age": "3600",
      },
    });

  const config = vapidConfig(env);
  // Owners are keyed from the private key, so without it there is nothing to match.
  const ownerOf = (uid: string) => keyedHash(env.VAPID_PRIVATE_KEY.trim(), OWNER_LABEL, uid);

  try {
    if (path === "/reminders/account") {
      if (request.method !== "DELETE") return error(405, "invalid-argument");
      const token = bearerToken(request);
      if (!token || token.length > 16384) return error(401, "unauthenticated");
      let uid: string;
      try {
        uid = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
      } catch {
        return error(401, "unauthenticated");
      }
      if (!env.VAPID_PRIVATE_KEY?.trim()) return done();
      const result = await call(env, "/cancel-owner", { owner: await ownerOf(uid) });
      return result.ok ? done() : error(503, "unavailable");
    }

    const test = path === "/reminders/test";
    if (test ? request.method !== "POST" : request.method !== "PUT" && request.method !== "DELETE")
      return error(405, "invalid-argument");
    let data: unknown;
    try {
      if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json")
        throw new Error("Expected JSON.");
      data = await readJsonBody(request, MAX_BODY_BYTES);
    } catch {
      return error(400, "invalid-argument");
    }

    if (request.method === "DELETE") {
      const cancellation = reminderCancellationSchema.safeParse(data);
      if (!cancellation.success) return error(400, "invalid-argument");
      const result = await call(env, "/cancel", cancellation.data);
      return result.ok ? done() : error(503, "unavailable");
    }

    if (!config) return error(503, "unavailable");
    if (test) {
      const wanted = reminderTestSchema.safeParse(data);
      if (!wanted.success) return error(400, "invalid-argument");
      const networkKey = await networkKeyOf(request, config.privateKey);
      if (!networkKey) return error(503, "unavailable");
      const result = await call(env, "/test", { endpoint: wanted.data.endpoint, networkKey });
      if (result.ok) return Response.json(await result.json<ReminderTestResult>(), { headers });
      if (result.status === 429) return error(429, "resource-exhausted");
      if (result.status === 404) return error(404, "not-found");
      return result.status === 502 ? error(502, "push-refused") : error(503, "unavailable");
    }

    const parsed = reminderRequestSchema.safeParse(data);
    if (!parsed.success) return error(400, "invalid-argument");
    const { subscription, frequency, locale } = parsed.data;
    const timeZone = canonicalTimeZone(parsed.data.timeZone);
    if (!timeZone || !isAllowedPushEndpoint(subscription.endpoint)) return error(400, "invalid-argument");
    try {
      await importSubscriptionKey(subscription.keys.p256dh);
      if (atob(subscription.keys.auth.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "")).length !== 16)
        throw new Error("Invalid auth secret.");
    } catch {
      return error(400, "invalid-argument");
    }

    let owner: string | null = null;
    const token = bearerToken(request);
    if (request.headers.has("Authorization") && !token) return error(401, "unauthenticated");
    if (token) {
      try {
        if (token.length > 16384) throw new Error("Token too large.");
        owner = await ownerOf(await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID));
      } catch {
        return error(401, "unauthenticated");
      }
    }
    const networkKey = await networkKeyOf(request, config.privateKey);
    if (!networkKey) return error(503, "unavailable");

    const result = await call(env, "/put", {
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      frequency,
      timeZone,
      locale,
      hour: parsed.data.hour ?? null,
      owner,
      networkKey,
    });
    if (result.status === 429) return error(429, "resource-exhausted");
    return result.ok ? done() : error(503, "unavailable");
  } catch {
    return error(503, "unavailable");
  }
}

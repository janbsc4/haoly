import { SignJWT } from "jose";

// Web Push with WebCrypto only: message encryption (RFC 8291, aes128gcm per
// RFC 8188) and VAPID application server identification (RFC 8292).

export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/=+$/, "").replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Imports a P-256 private scalar (base64url) with its raw uncompressed public key. */
export function importEcPrivateKey(
  privateScalar: string,
  publicKey: Uint8Array,
  algorithm: EcKeyImportParams,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error("Invalid public key.");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: privateScalar,
      x: base64UrlEncode(publicKey.slice(1, 33)),
      y: base64UrlEncode(publicKey.slice(33)),
    },
    algorithm,
    false,
    usages,
  );
}

/** Checks that a browser's public key is a real point on the curve. */
export async function importSubscriptionKey(p256dh: string): Promise<CryptoKey> {
  const raw = base64UrlDecode(p256dh);
  if (raw.length !== 65 || raw[0] !== 4) throw new Error("Invalid subscription key.");
  return crypto.subtle.importKey("raw", raw, { name: "ECDH", namedCurve: "P-256" }, false, []);
}

async function hkdf(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource },
    key,
    bytes * 8,
  );
  return new Uint8Array(bits);
}

export interface EphemeralKey {
  privateKey: CryptoKey;
  publicKey: Uint8Array;
}

async function newEphemeralKey(): Promise<EphemeralKey> {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return {
    privateKey: pair.privateKey,
    publicKey: new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  };
}

const encoder = new TextEncoder();
const RECORD_SIZE = 4096;

/** Encrypts a message into a single aes128gcm record. `fixed` exists for the RFC test vector. */
export async function encryptWebPush(
  plaintext: Uint8Array,
  subscription: { p256dh: string; auth: string },
  fixed?: { salt: Uint8Array; ephemeral: EphemeralKey },
): Promise<Uint8Array> {
  const userAgentPublic = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const ephemeral = fixed?.ephemeral ?? (await newEphemeralKey());
  if (plaintext.length > RECORD_SIZE - 86 - 17) throw new Error("Message too large.");

  const userAgentKey = await importSubscriptionKey(subscription.p256dh);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: userAgentKey }, ephemeral.privateKey, 256),
  );
  const keyMaterial = await hkdf(
    shared,
    authSecret,
    concat(encoder.encode("WebPush: info\0"), userAgentPublic, ephemeral.publicKey),
    32,
  );
  const contentKey = await hkdf(keyMaterial, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(keyMaterial, salt, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // 0x02 marks the last record; this payload is always a single record.
  const record = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      key,
      concat(plaintext, new Uint8Array([2])),
    ),
  );
  const header = new Uint8Array(21);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = ephemeral.publicKey.length;
  return concat(header, ephemeral.publicKey, record);
}

export interface VapidConfig {
  /** Raw uncompressed P-256 public key, base64url. */
  publicKey: string;
  /** The P-256 private scalar, base64url. */
  privateKey: string;
  subject: string;
}

const VAPID_LIFETIME_SECONDS = 11 * 3600;

/** Signs the Authorization header for one push service. Imports the key once. */
export function createVapidSigner(config: VapidConfig) {
  const key = importEcPrivateKey(
    config.privateKey.trim(),
    base64UrlDecode(config.publicKey.trim()),
    { name: "ECDSA", namedCurve: "P-256" },
    ["sign"],
  );
  // Signing reports a bad key; without this the runtime also logs it as an unhandled rejection.
  key.catch(() => undefined);
  return async (endpoint: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> => {
    const jwt = await new SignJWT()
      .setProtectedHeader({ typ: "JWT", alg: "ES256" })
      .setAudience(new URL(endpoint).origin)
      .setSubject(config.subject)
      .setExpirationTime(nowSeconds + VAPID_LIFETIME_SECONDS)
      .sign(await key);
    return `vapid t=${jwt}, k=${config.publicKey.trim()}`;
  };
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

// An undelivered reminder is worth a few hours; a stale one is noise, and the
// topic lets a newer reminder replace one that is still waiting.
const TTL_SECONDS = "14400";
const SEND_TIMEOUT_MS = 8000;

export interface PushResult {
  status: number;
  /** Apple names the cause of a refusal, such as "BadJwtToken"; other services may not. */
  reason: string | null;
}

/** 2xx is the only answer that means the push service took the message. */
export const pushAccepted = (status: number) => status >= 200 && status < 300;

async function refusalReason(response: Response): Promise<string | null> {
  try {
    const { reason } = (await response.json()) as { reason?: unknown };
    // A single word, so nothing about the device can slip into the logs through it.
    return typeof reason === "string" && /^[A-Za-z]{1,64}$/.test(reason) ? reason : null;
  } catch {
    return null;
  }
}

/** Sends one message and returns the push service's answer. Never follows redirects. */
export async function sendWebPush(
  target: PushTarget,
  message: unknown,
  sign: (endpoint: string) => Promise<string>,
  send: typeof fetch = fetch,
): Promise<PushResult> {
  const body = await encryptWebPush(encoder.encode(JSON.stringify(message)), target);
  const response = await send(target.endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    headers: {
      Authorization: await sign(target.endpoint),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: TTL_SECONDS,
      Urgency: "normal",
      Topic: "haoly-study",
    },
    body: body as BodyInit,
  });
  if (!pushAccepted(response.status)) {
    return { status: response.status, reason: await refusalReason(response) };
  }
  await response.body?.cancel();
  return { status: response.status, reason: null };
}

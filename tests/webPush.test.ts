// @vitest-environment node
import { decodeJwt, decodeProtectedHeader, importJWK, jwtVerify } from "jose";
import {
  base64UrlDecode,
  base64UrlEncode,
  createVapidSigner,
  encryptWebPush,
  importEcPrivateKey,
  sendWebPush,
} from "../worker/src/webPush";

// RFC 8291 Appendix A.
const vector = {
  plaintext: "When I grow up, I want to be a watermelon",
  serverPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  serverPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  clientPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  clientPrivate: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  body:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

async function vapidKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { privateKey: jwk.d as string, publicKey: base64UrlEncode(raw), publicJwk: await crypto.subtle.exportKey("jwk", pair.publicKey) };
}

it("encrypts exactly as the RFC 8291 Appendix A example", async () => {
  const publicKey = base64UrlDecode(vector.serverPublic);
  const body = await encryptWebPush(
    new TextEncoder().encode(vector.plaintext),
    { p256dh: vector.clientPublic, auth: vector.auth },
    {
      salt: base64UrlDecode(vector.salt),
      ephemeral: {
        publicKey,
        privateKey: await importEcPrivateKey(vector.serverPrivate, publicKey, { name: "ECDH", namedCurve: "P-256" }, ["deriveBits"]),
      },
    },
  );
  expect(base64UrlEncode(body)).toBe(vector.body);
});

it("frames a single aes128gcm record with a fresh ephemeral key and salt", async () => {
  const body = await encryptWebPush(new TextEncoder().encode("hola"), {
    p256dh: vector.clientPublic,
    auth: vector.auth,
  });
  // Header: salt(16) rs(4) idlen(1) keyid(65), then the encrypted record.
  expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
  expect(body[20]).toBe(65);
  expect(body.length).toBe(86 + "hola".length + 1 + 16);
});

describe("VAPID", () => {
  it("signs a short-lived ES256 token for the push service's origin", async () => {
    const keys = await vapidKeys();
    const header = await createVapidSigner({ ...keys, subject: "https://haoly.app" })(
      "https://fcm.googleapis.com/fcm/send/abc",
      1_800_000_000,
    );
    const [, token, key] = header.match(/^vapid t=(\S+), k=(\S+)$/) ?? [];
    expect(key).toBe(keys.publicKey);
    expect(decodeProtectedHeader(token)).toEqual({ typ: "JWT", alg: "ES256" });
    expect(decodeJwt(token)).toEqual({
      aud: "https://fcm.googleapis.com",
      sub: "https://haoly.app",
      exp: 1_800_000_000 + 11 * 3600,
    });
    const verifier = await importJWK(keys.publicJwk, "ES256");
    await expect(jwtVerify(token, verifier, { currentDate: new Date(1_800_000_000_000) })).resolves.toBeDefined();
  });
});

describe("sending", () => {
  it("posts one encrypted record with TTL, urgency and topic, and never follows redirects", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 201 }));
    const result = await sendWebPush(
      { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: vector.clientPublic, auth: vector.auth },
      { title: "t", body: "b", url: "/study/en/" },
      async () => "vapid t=x, k=y",
      send,
    );
    expect(result).toEqual({ status: 201, reason: null });
    const [url, init] = send.mock.calls[0];
    expect(url).toBe("https://fcm.googleapis.com/fcm/send/abc");
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(init?.headers).toMatchObject({
      Authorization: "vapid t=x, k=y",
      "Content-Encoding": "aes128gcm",
      TTL: "14400",
      Urgency: "normal",
      Topic: "haoly-study",
    });
  });

  it.each([
    ["Apple's reason for a refusal", JSON.stringify({ reason: "BadJwtToken" }), "BadJwtToken"],
    ["nothing when the reason is not a single word", JSON.stringify({ reason: "https://web.push.apple.com/device" }), null],
    ["nothing when the body is not JSON", "push subscription has unsubscribed or expired.", null],
  ])("reports %s", async (_what, body, reason) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 403 }));
    await expect(sendWebPush(
      { endpoint: "https://web.push.apple.com/device", p256dh: vector.clientPublic, auth: vector.auth },
      { title: "t" },
      async () => "vapid t=x, k=y",
      send,
    )).resolves.toEqual({ status: 403, reason });
  });
});

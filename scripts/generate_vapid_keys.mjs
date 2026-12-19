// Generates the VAPID key pair for study reminders.
//
//   node scripts/generate_vapid_keys.mjs <private-key-file>
//   node scripts/generate_vapid_keys.mjs - | npx wrangler secret put VAPID_PRIVATE_KEY --config worker/wrangler.jsonc
//
// The private key (the raw 32 byte P-256 scalar, base64url) goes only to the file
// or to stdout when the argument is "-", never to a terminal. The public key is
// not secret: it is printed to stderr for VAPID_PUBLIC_KEY in worker/wrangler.jsonc
// and PUBLIC_REMINDERS_VAPID_KEY for the site.
import { Buffer } from "node:buffer";
import { generateKeyPairSync } from "node:crypto";
import { writeFileSync } from "node:fs";

const target = process.argv[2];
if (!target || process.argv.length > 3) {
  console.error("Usage: node scripts/generate_vapid_keys.mjs <private-key-file | ->");
  process.exit(2);
}
if (target === "-" && process.stdout.isTTY) {
  console.error("Refusing to print the private key to a terminal. Pipe it to wrangler or pass a file path.");
  process.exit(2);
}

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const { d, x, y } = privateKey.export({ format: "jwk" });
const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]);

if (target === "-") process.stdout.write(d);
else writeFileSync(target, d, { flag: "wx", mode: 0o600 });
console.error(`VAPID public key: ${publicKey.toString("base64url")}`);

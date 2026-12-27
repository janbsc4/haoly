#!/usr/bin/env node
// Signs a file for the apps already installed, which only accept updates signed with this key.
// Writes the signature next to the file, as <file>.sig in Base64.
//   sign.mjs <file>
//   MAC_UPDATE_PRIVATE_KEY, MAC_UPDATE_PUBLIC_KEY   the key of the Mac app's updates (docs/mac-app.md)
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const [file] = process.argv.slice(2);
const seed = Buffer.from(process.env.MAC_UPDATE_PRIVATE_KEY ?? "", "base64");
if (!file || seed.length !== 32) {
  console.error(`Needs a file, and a private key of 32 bytes instead of ${seed.length}.`);
  process.exit(1);
}
// What comes before the 32 bytes of an Ed25519 key in the formats that Node reads (RFC 8410).
const privateKey = createPrivateKey({
  key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8",
});
const publicKey = createPublicKey({
  key: Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(process.env.MAC_UPDATE_PUBLIC_KEY ?? "", "base64"),
  ]),
  format: "der", type: "spki",
});
const content = readFileSync(file);
const signature = sign(null, content, privateKey);
if (!verify(null, content, publicKey, signature)) {
  console.error("The private key does not belong to the public one that installed apps have.");
  process.exit(1);
}
writeFileSync(`${file}.sig`, signature.toString("base64"));

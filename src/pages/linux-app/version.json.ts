import { LINUX_DOWNLOAD_URL, LINUX_VERSION } from "../../lib/linuxMessages";

// Installed Linux apps read this to update themselves (linux/Sources/HaolyBridge/AppUpdate.swift).
export function GET() {
  return new Response(JSON.stringify({ version: LINUX_VERSION, url: LINUX_DOWNLOAD_URL }), {
    headers: { "Content-Type": "application/json" },
  });
}

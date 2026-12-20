import { BUILD_ID } from "../lib/buildId";

// Read by installed apps with `cache: "no-store"` to learn whether a newer build is live.
export function GET() {
  return new Response(JSON.stringify({ build: BUILD_ID }), {
    headers: { "Content-Type": "application/json" },
  });
}

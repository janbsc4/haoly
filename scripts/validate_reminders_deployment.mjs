import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { REMINDERS_CONTRACT_VERSION } from "../shared/reminders.ts";

/**
 * Fails unless the live Worker accepts every reminder request this site sends. The Worker
 * rejects unknown fields, so a site that ships first would break turning reminders on.
 */
export async function assertDeployedRemindersContract(apiUrl, expected, fetchImpl = globalThis.fetch) {
  const url = new URL(`${apiUrl.replace(/\/$/, "")}/contract`);
  const response = await fetchImpl(url, { signal: globalThis.AbortSignal.timeout(10000) });
  if (!response.ok) {
    throw new Error(
      `Reminders contract check returned HTTP ${response.status}. Run npm run deploy:chat before deploying Pages.`,
    );
  }
  const actual = (await response.json())?.version;
  if (!Number.isInteger(actual) || actual < expected) {
    throw new Error(
      `Reminders contract mismatch: the site needs version ${expected} or later, the live Worker serves ${actual}. ` +
      "Run npm run deploy:chat before deploying Pages.",
    );
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  const apiUrl = process.env.PUBLIC_REMINDERS_API_URL;
  if (!apiUrl || !process.env.PUBLIC_REMINDERS_VAPID_KEY) {
    console.log("Skipped deployed reminders contract check: reminders are not configured.");
  } else {
    await assertDeployedRemindersContract(apiUrl, REMINDERS_CONTRACT_VERSION);
    console.log(`Deployed Worker accepts reminders contract version ${REMINDERS_CONTRACT_VERSION}.`);
  }
}

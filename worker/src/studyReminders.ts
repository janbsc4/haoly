import type { DurableObjectState } from "@cloudflare/workers-types";
import { z } from "zod";
import type { ReminderPushMessage, ReminderTestResult } from "../../shared/reminders";
import {
  reminderLimits,
  reminderMessage,
  testMessage,
  vapidConfig,
  type ReminderEnv,
} from "./reminderConfig";
import { ReminderStore } from "./reminderStore";
import { createVapidSigner, pushAccepted, sendWebPush, type PushTarget } from "./webPush";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const putSchema = z.object({
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
  frequency: z.enum(["daily", "weekly"]),
  timeZone: z.string(),
  locale: z.enum(["es", "en"]),
  // A missing key reads as null, so an older Worker isolate mid-rollout can still store.
  hour: z.number().int().min(0).max(23).nullable().default(null),
  owner: hash.nullable(),
  networkKey: hash,
});

const testSchema = z.object({ endpoint: z.string(), networkKey: hash });

/**
 * Sends one notification and returns the push service's status, or 0 when it gave none. A refusal
 * is otherwise invisible, so it is logged: only the service's host and its reason, never the endpoint.
 */
async function deliver(
  kind: "reminder" | "test",
  target: PushTarget,
  message: ReminderPushMessage,
  sign: (endpoint: string) => Promise<string>,
): Promise<number> {
  const service = new URL(target.endpoint).hostname;
  try {
    const { status, reason } = await sendWebPush(target, message, sign);
    if (!pushAccepted(status))
      console.warn(JSON.stringify({ event: "push-refused", kind, service, status, reason }));
    return status;
  } catch (error) {
    // A bad signing key or a timeout. The name says which; a message could quote the endpoint.
    const name = error instanceof Error ? error.name : "unknown";
    console.warn(JSON.stringify({ event: "push-failed", kind, service, error: name }));
    return 0;
  }
}

// Single instance, no public route: the Worker validates everything first and
// this object only stores subscriptions and sends the due ones.
export class StudyReminders {
  private store: ReminderStore;

  constructor(
    ctx: DurableObjectState,
    private env: ReminderEnv,
  ) {
    this.store = new ReminderStore(ctx.storage.sql, reminderLimits(env));
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    try {
      if (path === "/put") {
        const result = this.store.put(putSchema.parse(await request.json()));
        return result === "stored"
          ? new Response(null, { status: 204 })
          : new Response(null, { status: result === "full" ? 503 : 429 });
      }
      if (path === "/cancel") {
        this.store.cancel(z.object({ endpoint: z.string() }).parse(await request.json()).endpoint);
        return new Response(null, { status: 204 });
      }
      if (path === "/cancel-owner") {
        this.store.cancelOwner(z.object({ owner: hash }).parse(await request.json()).owner);
        return new Response(null, { status: 204 });
      }
      if (path === "/test") return await this.test(testSchema.parse(await request.json()));
      if (path === "/run") return Response.json(await this.run());
    } catch {
      return new Response(null, { status: 503 });
    }
    return new Response(null, { status: 404 });
  }

  private async test({ endpoint, networkKey }: z.infer<typeof testSchema>): Promise<Response> {
    const config = vapidConfig(this.env);
    if (!config) return new Response(null, { status: 503 });
    const device = this.store.claimTest(endpoint, networkKey);
    if (device === "network-limit") return new Response(null, { status: 429 });
    if (device === "unknown") return new Response(null, { status: 404 });
    const status = await deliver("test", device, testMessage(device.locale), createVapidSigner(config));
    if (!pushAccepted(status)) return new Response(null, { status: 502 });
    return Response.json({ nextReminderAt: device.nextSendAt } satisfies ReminderTestResult);
  }

  private async run() {
    const config = vapidConfig(this.env);
    if (!config) return { sent: 0, skipped: 0, removed: 0, failed: 0 };
    const sign = createVapidSigner(config);
    const summary = await this.store.processDue((reminder) =>
      deliver("reminder", reminder, reminderMessage(reminder.locale), sign),
    );
    // Most runs find nothing due; the others are the only record that reminders go out.
    if (Object.values(summary).some((count) => count > 0))
      console.log(JSON.stringify({ event: "reminders-run", ...summary }));
    return summary;
  }
}

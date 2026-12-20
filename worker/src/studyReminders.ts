import type { DurableObjectState } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  reminderLimits,
  reminderMessage,
  vapidConfig,
  type ReminderEnv,
} from "./reminderConfig";
import { ReminderStore } from "./reminderStore";
import { createVapidSigner, sendWebPush } from "./webPush";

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
      if (path === "/run") return Response.json(await this.run());
    } catch {
      return new Response(null, { status: 503 });
    }
    return new Response(null, { status: 404 });
  }

  private async run() {
    const config = vapidConfig(this.env);
    if (!config) return { sent: 0, skipped: 0, removed: 0, failed: 0 };
    const sign = createVapidSigner(config);
    return this.store.processDue((reminder) =>
      sendWebPush(reminder, reminderMessage(reminder.locale), sign),
    );
  }
}

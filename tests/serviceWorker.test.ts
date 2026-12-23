import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync("public/sw.js", "utf8");
const SCOPE = "https://haoly.app/";

type Handler = (event: unknown) => void;

/** Runs public/sw.js against a fake worker scope and returns what it did. */
function runWorker(openWindows: Array<{ url: string; focus: () => Promise<unknown> }> = []) {
  const handlers: Record<string, Handler> = {};
  const showNotification = vi.fn(async () => undefined);
  const openWindow = vi.fn(async () => undefined);
  const scope = {
    addEventListener: (type: string, handler: Handler) => { handlers[type] = handler; },
    registration: { scope: SCOPE, showNotification },
    location: new URL(`${SCOPE}sw.js`),
    clients: { matchAll: vi.fn(async () => openWindows), openWindow },
  };
  runInNewContext(source, { self: scope, URL });

  const waited: Promise<unknown>[] = [];
  const push = async (payload: unknown) => {
    handlers.push({
      data: payload === undefined ? null : { json: () => (typeof payload === "string" ? JSON.parse(payload) : payload) },
      waitUntil: (promise: Promise<unknown>) => waited.push(promise),
    });
    await Promise.all(waited);
  };
  const click = async (data: unknown) => {
    const close = vi.fn();
    handlers.notificationclick({ notification: { data, close }, waitUntil: (promise: Promise<unknown>) => waited.push(promise) });
    await Promise.all(waited);
    return close;
  };
  return { handlers, showNotification, openWindow, push, click };
}

describe("reminder service worker", () => {
  it("only handles push and notification clicks, with no fetch handler or caching", () => {
    const { handlers } = runWorker();
    expect(Object.keys(handlers).sort()).toEqual(["notificationclick", "push"]);
    expect(source).not.toMatch(/addEventListener\(["']fetch|\bcaches\b/);
  });

  it("shows the payload with Haoly's icon and a stable tag", async () => {
    const worker = runWorker();
    await worker.push({ title: "Time for Chinese", body: "Three cards are waiting.", url: "/study/en/" });
    expect(worker.showNotification).toHaveBeenCalledWith("Time for Chinese", expect.objectContaining({
      body: "Three cards are waiting.",
      icon: `${SCOPE}icon-192.png`,
      tag: "haoly-study-reminder",
      renotify: true,
      data: { url: `${SCOPE}study/en/` },
    }));
  });

  it.each([
    ["a missing payload", undefined],
    ["a malformed payload", "{not json"],
    ["a payload of the wrong shape", { title: 3, body: null }],
  ])("shows a sensible default for %s", async (_name, payload) => {
    const worker = runWorker();
    await worker.push(payload);
    expect(worker.showNotification).toHaveBeenCalledWith("Haoly", expect.objectContaining({
      body: expect.stringMatching(/\S/),
      tag: "haoly-study-reminder",
      data: { url: `${SCOPE}study/` },
    }));
  });

  it("focuses an open Haoly study window instead of opening another", async () => {
    const focus = vi.fn(async () => undefined);
    const worker = runWorker([{ url: `${SCOPE}study/es/`, focus }]);
    const close = await worker.click({ url: `${SCOPE}study/es/` });
    expect(close).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(worker.openWindow).not.toHaveBeenCalled();
  });

  it("opens the payload's page when no study window is open", async () => {
    const worker = runWorker([{ url: `${SCOPE}es/`, focus: vi.fn() }]);
    await worker.click({ url: `${SCOPE}study/es/` });
    expect(worker.openWindow).toHaveBeenCalledWith(`${SCOPE}study/es/`);
  });

  it("never opens another site's address", async () => {
    const worker = runWorker();
    await worker.click({ url: "https://evil.example/phish" });
    expect(worker.openWindow).toHaveBeenCalledWith(`${SCOPE}study/`);
  });
});

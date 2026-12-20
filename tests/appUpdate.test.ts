import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BUILD_META_NAME,
  MIN_CHECK_GAP_MS,
  RELOADED_FOR_KEY,
  createUpdateCheck,
  documentHasUnsentText,
  fetchLiveBuild,
  watchForNewVersion,
  type UpdateCheckEnvironment,
} from "../src/lib/appUpdate";

const VERSION_URL = "https://haoly.app/version.json";

function serving(body: unknown, ok = true) {
  return vi.fn(async () => ({ ok, json: async () => body }) as Response);
}

function memoryStorage() {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
}

function environment(overrides: Partial<UpdateCheckEnvironment> = {}) {
  let clock = 1_000_000;
  const env: UpdateCheckEnvironment & { advance: (ms: number) => void } = {
    currentBuild: "old",
    versionUrl: VERSION_URL,
    fetch: serving({ build: "new" }),
    reload: vi.fn(),
    now: () => clock,
    storage: memoryStorage(),
    hasUnsentText: () => false,
    advance: (ms) => { clock += ms; },
    ...overrides,
  };
  return env;
}

describe("fetchLiveBuild", () => {
  it("asks for version.json past the HTTP cache and returns its build id", async () => {
    const fetch = serving({ build: "abc123" });
    await expect(fetchLiveBuild(VERSION_URL, fetch)).resolves.toBe("abc123");
    expect(fetch).toHaveBeenCalledWith(VERSION_URL, { cache: "no-store" });
  });

  it.each([
    ["offline", vi.fn(async () => { throw new TypeError("Load failed"); })],
    ["an error status", serving({ build: "abc123" }, false)],
    ["a body without a build id", serving({ version: 2 })],
    ["an empty build id", serving({ build: "" })],
    ["a null body", serving(null)],
  ])("returns null when %s", async (_case, fetch) => {
    await expect(fetchLiveBuild(VERSION_URL, fetch as typeof globalThis.fetch)).resolves.toBeNull();
  });
});

describe("createUpdateCheck", () => {
  it("reloads when a newer build is live", async () => {
    const env = environment();
    await expect(createUpdateCheck(env)()).resolves.toBe(true);
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("stays put when the live build is the running one", async () => {
    const env = environment({ fetch: serving({ build: "old" }) });
    await expect(createUpdateCheck(env)()).resolves.toBe(false);
    expect(env.reload).not.toHaveBeenCalled();
  });

  it("stays put offline", async () => {
    const env = environment({ fetch: vi.fn(async () => { throw new TypeError("Load failed"); }) });
    await createUpdateCheck(env)();
    expect(env.reload).not.toHaveBeenCalled();
  });

  it("asks the server at most once a minute", async () => {
    const env = environment({ fetch: serving({ build: "old" }) });
    const check = createUpdateCheck(env);
    await check();
    env.advance(MIN_CHECK_GAP_MS - 1);
    await check();
    expect(env.fetch).toHaveBeenCalledTimes(1);
    env.advance(1);
    await check();
    expect(env.fetch).toHaveBeenCalledTimes(2);
  });

  it("never reloads twice for the same build, so a stale cached page cannot loop", async () => {
    const storage = memoryStorage();
    storage.setItem(RELOADED_FOR_KEY, "new");
    const env = environment({ storage });
    await createUpdateCheck(env)();
    expect(env.reload).not.toHaveBeenCalled();
  });

  it("remembers the build it reloaded for", async () => {
    const env = environment();
    await createUpdateCheck(env)();
    expect(env.storage?.getItem(RELOADED_FOR_KEY)).toBe("new");
  });

  it("still reloads when storage is unavailable", async () => {
    const env = environment({ storage: { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } } });
    await createUpdateCheck(env)();
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("waits while the learner has unsent text, then reloads on the next return", async () => {
    let typing = true;
    const env = environment({ hasUnsentText: () => typing });
    const check = createUpdateCheck(env);
    await check();
    expect(env.reload).not.toHaveBeenCalled();
    typing = false;
    await check();
    expect(env.reload).toHaveBeenCalledTimes(1);
  });
});

describe("documentHasUnsentText", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("sees a typed message", () => {
    document.body.innerHTML = "<textarea></textarea>";
    document.querySelector("textarea")!.value = "你好";
    expect(documentHasUnsentText(document)).toBe(true);
  });

  it("ignores empty or blank fields and non-text inputs", () => {
    document.body.innerHTML = '<textarea></textarea><input type="text" value="  "><input type="checkbox" value="on">';
    expect(documentHasUnsentText(document)).toBe(false);
  });
});

describe("watchForNewVersion", () => {
  afterEach(() => {
    document.head.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("does nothing on a page without a build stamp", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    watchForNewVersion()();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("checks the site's version.json at once and again when the page comes back into view", async () => {
    document.head.innerHTML = `<meta name="${BUILD_META_NAME}" content="current">`;
    const fetch = serving({ build: "current" });
    vi.stubGlobal("fetch", fetch);
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const stop = watchForNewVersion();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(fetch).toHaveBeenCalledWith("http://localhost/version.json", { cache: "no-store" });
    await new Promise((settled) => setTimeout(settled, 0));

    now.mockReturnValue(1_000_000 + MIN_CHECK_GAP_MS);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));

    stop();
    now.mockReturnValue(1_000_000 + 2 * MIN_CHECK_GAP_MS);
    window.dispatchEvent(new Event("pageshow"));
    expect(fetch).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });
});

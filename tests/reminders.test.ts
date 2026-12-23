import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  changeReminderHour,
  disableReminders,
  enableReminders,
  readStoredReminders,
  removeAccountReminders,
  resetRemindersForTests,
  syncReminders,
} from "../src/lib/reminders";
import {
  REMINDERS_STATE_KEY,
  remindersAskable,
  remindersConfigured,
  remindersMenuAvailable,
  storedReminderHour,
} from "../src/lib/remindersSupport";

const auth = vi.hoisted(() => ({
  user: null as null | { uid: string; isAnonymous: boolean; getIdToken: () => Promise<string> },
}));
vi.mock("../src/lib/firebaseAuth", () => ({ currentFirebaseUser: () => auth.user }));

function signInAs(uid: string, getIdToken = async () => `token-of-${uid}`) {
  auth.user = { uid, isAnonymous: false, getIdToken };
}

const API = "https://worker.test/reminders";
const subscriptionJson = {
  endpoint: "https://push.test/device-1",
  keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) },
};

/** A browser with push: a fake registration whose subscription state the tests can inspect. */
function installPushBrowser(permission: NotificationPermission = "default") {
  let subscription: { endpoint: string; toJSON: () => typeof subscriptionJson; unsubscribe: ReturnType<typeof vi.fn> } | null = null;
  const makeSubscription = (endpoint = subscriptionJson.endpoint) => ({
    endpoint,
    toJSON: () => ({ ...subscriptionJson, endpoint }),
    unsubscribe: vi.fn(async () => { subscription = null; return true; }),
  });
  const pushManager = {
    getSubscription: vi.fn(async () => subscription),
    subscribe: vi.fn(async () => (subscription = makeSubscription())),
  };
  const worker = { pushManager };
  const requestPermission = vi.fn(async () => permission);
  vi.stubGlobal("Notification", Object.assign(function () {}, { permission, requestPermission }));
  vi.stubGlobal("PushManager", function () {});
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: {
      register: vi.fn(async () => worker),
      ready: Promise.resolve(worker),
      getRegistration: vi.fn(async () => worker),
    },
  });
  return {
    pushManager,
    requestPermission,
    setPermission(next: NotificationPermission) {
      (Notification as unknown as { permission: string }).permission = next;
    },
    subscribeExisting(endpoint?: string) { subscription = makeSubscription(endpoint); return subscription; },
    get subscription() { return subscription; },
  };
}

const requests = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), method: init?.method as string, headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(init.body as string) : undefined }));

describe("study reminders client", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    auth.user = null;
    vi.stubEnv("PUBLIC_REMINDERS_API_URL", API);
    vi.stubEnv("PUBLIC_REMINDERS_VAPID_KEY", "BNc-vapid-public-key");
    window.localStorage.clear();
    resetRemindersForTests();
    document.documentElement.lang = "es";
    fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("availability", () => {
    it("is hidden unless both public variables are set", () => {
      installPushBrowser();
      expect(remindersMenuAvailable()).toBe(true);
      vi.stubEnv("PUBLIC_REMINDERS_VAPID_KEY", "");
      expect(remindersConfigured()).toBe(false);
      expect(remindersMenuAvailable()).toBe(false);
      expect(remindersAskable()).toBe(false);
    });

    it("is hidden when push is not supported, as in an ordinary iOS tab", () => {
      vi.stubGlobal("Notification", undefined);
      expect(remindersMenuAvailable()).toBe(false);
    });

    it("is hidden before asking when the browser already blocked notifications", () => {
      installPushBrowser("denied");
      expect(remindersAskable()).toBe(false);
      expect(remindersMenuAvailable()).toBe(false);
    });
  });

  describe("turning reminders on", () => {
    it("asks for permission only when a frequency is chosen, then subscribes and tells the Worker", async () => {
      const browser = installPushBrowser("granted");
      expect(browser.requestPermission).not.toHaveBeenCalled();
      const result = await enableReminders("daily");
      expect(result.result).toBe("enabled");
      expect(browser.requestPermission).toHaveBeenCalledTimes(1);
      const [put] = requests(fetchMock);
      expect(put).toMatchObject({ url: API, method: "PUT", body: { frequency: "daily", locale: "es", subscription: subscriptionJson } });
      expect(put.body.timeZone).toBeTruthy();
      expect(put.headers.Authorization).toBeUndefined();
      expect(readStoredReminders()).toMatchObject({ frequency: "daily", endpoint: subscriptionJson.endpoint });
    });

    it("asks for permission before anything is awaited, so it counts as part of the click", async () => {
      const browser = installPushBrowser("granted");
      const pending = enableReminders("weekly");
      expect(browser.requestPermission).toHaveBeenCalledTimes(1);
      await pending;
    });

    it("explains a refusal and creates nothing", async () => {
      const browser = installPushBrowser("denied");
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "denied" });
      expect(browser.pushManager.subscribe).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(readStoredReminders()).toBeNull();
    });

    it("treats a dismissed permission window as not now", async () => {
      const browser = installPushBrowser("default");
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "dismissed" });
      expect(browser.pushManager.subscribe).not.toHaveBeenCalled();
      expect(readStoredReminders()).toBeNull();
    });

    it("undoes the half-made subscription when the Worker cannot be reached", async () => {
      const browser = installPushBrowser("granted");
      fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "failed" });
      expect(browser.subscription).toBeNull();
      expect(readStoredReminders()).toBeNull();
    });

    it("undoes the subscription when the Worker rejects the request", async () => {
      const browser = installPushBrowser("granted");
      fetchMock.mockResolvedValue(new Response("nope", { status: 500 }));
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "failed" });
      expect(browser.subscription).toBeNull();
      expect(readStoredReminders()).toBeNull();
    });

    it("reports a failure to subscribe truthfully and stays off", async () => {
      const browser = installPushBrowser("granted");
      browser.pushManager.subscribe.mockRejectedValue(new Error("push service unavailable"));
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "failed" });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(readStoredReminders()).toBeNull();
    });

    it("can retry after a failure", async () => {
      installPushBrowser("granted");
      fetchMock.mockRejectedValueOnce(new TypeError("offline"));
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "failed" });
      await expect(enableReminders("daily")).resolves.toMatchObject({ result: "enabled" });
    });

    it("keeps a previous subscription when switching frequency fails", async () => {
      const browser = installPushBrowser("granted");
      await enableReminders("daily");
      fetchMock.mockRejectedValue(new TypeError("offline"));
      await expect(enableReminders("weekly")).resolves.toMatchObject({ result: "failed" });
      expect(browser.subscription).not.toBeNull();
      expect(readStoredReminders()?.frequency).toBe("daily");
    });
  });

  describe("the test notification after turning reminders on", () => {
    const answerTest = (answer: () => Promise<Response>) => {
      fetchMock = vi.fn(async (url: string) => (url.endsWith("/test") ? answer() : new Response(null, { status: 204 })));
      vi.stubGlobal("fetch", fetchMock);
    };

    it("asks the Worker to notify this device and reports when the first reminder is due", async () => {
      installPushBrowser("granted");
      answerTest(async () => Response.json({ nextReminderAt: 1_800_000_000_000 }));
      await expect(enableReminders("daily")).resolves.toEqual({ result: "enabled", nextReminderAt: 1_800_000_000_000 });
      expect(requests(fetchMock)[1]).toMatchObject({
        url: `${API}/test`, method: "POST", body: { endpoint: subscriptionJson.endpoint },
      });
    });

    it("turns reminders off everywhere when the push service refuses this device", async () => {
      const browser = installPushBrowser("granted");
      answerTest(async () => Response.json({ error: { code: "push-refused" } }, { status: 502 }));
      await expect(enableReminders("daily")).resolves.toEqual({ result: "refused", nextReminderAt: null });
      expect(requests(fetchMock).at(-1)).toMatchObject({ url: API, method: "DELETE", body: { endpoint: subscriptionJson.endpoint } });
      expect(browser.subscription).toBeNull();
      expect(readStoredReminders()).toBeNull();
    });

    it.each([
      ["the connection drops", () => Promise.reject(new TypeError("offline"))],
      ["the daily limit is used up", () => Promise.resolve(new Response(null, { status: 429 }))],
    ])("keeps reminders on, without claiming a test was sent, when %s", async (_why, answer) => {
      installPushBrowser("granted");
      answerTest(answer);
      await expect(enableReminders("daily")).resolves.toEqual({ result: "enabled", nextReminderAt: null });
      expect(readStoredReminders()?.frequency).toBe("daily");
    });
  });

  describe("the reminder time", () => {
    it("sends 19:00 unless the learner chose another hour", async () => {
      installPushBrowser("granted");
      await enableReminders("daily");
      expect(requests(fetchMock)[0].body.hour).toBe(19);
      expect(readStoredReminders()?.hour).toBe(19);
    });

    it("sends and remembers the hour chosen when turning reminders on", async () => {
      installPushBrowser("granted");
      await enableReminders("weekly", 8);
      expect(requests(fetchMock)[0].body).toMatchObject({ frequency: "weekly", hour: 8 });
      expect(storedReminderHour()).toBe(8);
    });

    it("keeps the saved hour when only the frequency changes", async () => {
      installPushBrowser("granted");
      await enableReminders("daily", 8);
      fetchMock.mockClear();
      await enableReminders("weekly");
      expect(requests(fetchMock)[0].body).toMatchObject({ frequency: "weekly", hour: 8 });
    });

    it("changes the hour with exactly one request and keeps the frequency", async () => {
      installPushBrowser("granted");
      await enableReminders("weekly");
      fetchMock.mockClear();
      await expect(changeReminderHour(7)).resolves.toBe("saved");
      expect(requests(fetchMock)).toEqual([
        expect.objectContaining({ method: "PUT", body: expect.objectContaining({ frequency: "weekly", hour: 7 }) }),
      ]);
      expect(readStoredReminders()).toMatchObject({ frequency: "weekly", hour: 7 });
    });

    it("keeps the previous hour when the change cannot be sent", async () => {
      installPushBrowser("granted");
      await enableReminders("daily", 8);
      fetchMock.mockRejectedValue(new TypeError("offline"));
      await expect(changeReminderHour(9)).resolves.toBe("failed");
      expect(storedReminderHour()).toBe(8);
    });

    it("says the browser blocked notifications when permission was revoked since turning reminders on", async () => {
      const browser = installPushBrowser("granted");
      await enableReminders("daily");
      fetchMock.mockClear();
      browser.setPermission("denied");
      await expect(changeReminderHour(8)).resolves.toBe("denied");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("sends nothing when reminders are off", async () => {
      installPushBrowser("granted");
      await expect(changeReminderHour(8)).resolves.toBe("failed");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("re-sends the saved hour when a visit refreshes the device", async () => {
      installPushBrowser("granted");
      await enableReminders("daily", 6);
      fetchMock.mockClear();
      document.documentElement.lang = "en";
      await syncReminders();
      expect(requests(fetchMock)[0].body).toMatchObject({ hour: 6, locale: "en" });
    });

    it("treats settings saved before the hour existed as 19:00", async () => {
      installPushBrowser("granted").subscribeExisting();
      window.localStorage.setItem(REMINDERS_STATE_KEY, JSON.stringify({
        frequency: "daily", endpoint: subscriptionJson.endpoint, timeZone: "UTC", locale: "es", account: "guest", confirmedAt: 0, pendingDeletions: [],
      }));
      expect(storedReminderHour()).toBe(19);
      await syncReminders();
      expect(requests(fetchMock)[0].body).toMatchObject({ frequency: "daily", hour: 19 });
    });
  });

  describe("turning reminders off", () => {
    it("deletes at the server, then unsubscribes in the browser", async () => {
      const browser = installPushBrowser("granted");
      await enableReminders("daily");
      fetchMock.mockClear();
      await disableReminders();
      expect(requests(fetchMock)).toEqual([expect.objectContaining({ url: API, method: "DELETE", body: { endpoint: subscriptionJson.endpoint } })]);
      expect(browser.subscription).toBeNull();
      expect(readStoredReminders()).toBeNull();
    });

    it("still unsubscribes locally when the server is unreachable and retries the deletion on a later visit", async () => {
      const browser = installPushBrowser("granted");
      await enableReminders("daily");
      fetchMock.mockRejectedValue(new TypeError("offline"));
      await disableReminders();
      expect(browser.subscription).toBeNull();
      expect(readStoredReminders()).toMatchObject({ frequency: null, pendingDeletions: [subscriptionJson.endpoint] });

      fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
      await syncReminders();
      expect(requests(fetchMock)).toEqual([expect.objectContaining({ method: "DELETE", body: { endpoint: subscriptionJson.endpoint } })]);
      expect(readStoredReminders()).toBeNull();
    });
  });

  describe("on each visit", () => {
    async function remindersOn() {
      const browser = installPushBrowser("granted");
      await enableReminders("daily");
      await syncReminders();
      fetchMock.mockClear();
      return browser;
    }

    it("sends nothing when nothing changed", async () => {
      await remindersOn();
      await syncReminders();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("confirms the device every few days, in case the server lost it", async () => {
      await remindersOn();
      const days = (count: number) => Date.now() + count * 24 * 60 * 60 * 1000;
      const [soon, later] = [days(2), days(4)];
      vi.spyOn(Date, "now").mockReturnValue(soon);
      await syncReminders();
      expect(fetchMock).not.toHaveBeenCalled();
      vi.mocked(Date.now).mockReturnValue(later);
      await syncReminders();
      await syncReminders();
      expect(requests(fetchMock)).toEqual([expect.objectContaining({ method: "PUT", body: expect.objectContaining({ frequency: "daily" }) })]);
    });

    it("re-sends quietly when the endpoint changed", async () => {
      const browser = await remindersOn();
      browser.subscribeExisting("https://push.test/device-2");
      await syncReminders();
      expect(requests(fetchMock)).toEqual([expect.objectContaining({ method: "PUT", body: expect.objectContaining({ subscription: expect.objectContaining({ endpoint: "https://push.test/device-2" }) }) })]);
    });

    it("re-sends when the learner switched language", async () => {
      await remindersOn();
      document.documentElement.lang = "en";
      await syncReminders();
      expect(requests(fetchMock)[0].body.locale).toBe("en");
    });

    it("re-sends when the time zone changed", async () => {
      await remindersOn();
      vi.spyOn(Intl, "DateTimeFormat").mockReturnValue({ resolvedOptions: () => ({ timeZone: "Asia/Tokyo" }) } as Intl.DateTimeFormat);
      await syncReminders();
      expect(requests(fetchMock)[0].body.timeZone).toBe("Asia/Tokyo");
    });

    it("re-sends with the token when the learner signs in or out", async () => {
      await remindersOn();
      signInAs("uid-1");
      await syncReminders();
      expect(requests(fetchMock)[0].headers.Authorization).toBe("Bearer token-of-uid-1");
      fetchMock.mockClear();
      await syncReminders();
      expect(fetchMock).not.toHaveBeenCalled();
      auth.user = null;
      await syncReminders();
      expect(requests(fetchMock)[0].headers.Authorization).toBeUndefined();
    });

    it("marks reminders off when the permission was revoked", async () => {
      const browser = await remindersOn();
      browser.setPermission("denied");
      await syncReminders();
      expect(readStoredReminders()?.frequency).toBeNull();
      expect(browser.subscription).toBeNull();
    });

    it("does nothing for learners without reminders", async () => {
      installPushBrowser("granted");
      await syncReminders();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(window.localStorage.getItem(REMINDERS_STATE_KEY)).toBeNull();
    });
  });

  it("links a device to the signed-in account, so deleting the account can find it", async () => {
    installPushBrowser("granted");
    signInAs("uid-1");
    expect(await enableReminders("weekly")).toMatchObject({ result: "enabled" });
    expect(requests(fetchMock)[0].headers.Authorization).toBe("Bearer token-of-uid-1");
    expect(readStoredReminders()?.account).toBe("uid-1");
  });

  it("stays off rather than subscribing a signed-in learner as a guest when the token can't be refreshed", async () => {
    const browser = installPushBrowser("granted");
    signInAs("uid-1", async () => { throw new Error("offline"); });
    expect(await enableReminders("daily")).toMatchObject({ result: "failed" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(browser.subscription).toBeNull();
    expect(readStoredReminders()).toBeNull();
  });

  it("removes an account's devices with the account's token", async () => {
    installPushBrowser("granted");
    await removeAccountReminders("token-abc");
    expect(requests(fetchMock)).toEqual([expect.objectContaining({ url: `${API}/account`, method: "DELETE", headers: expect.objectContaining({ Authorization: "Bearer token-abc" }) })]);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  HOME_SCREEN_HINT_DISMISSED_KEY,
  captureInstallEvents,
  detectInstallKind,
  getInstallState,
  refreshInstallStateForTests,
  rememberInstallDismissed,
  requestNativeInstall,
  resetInstallStateForTests,
  type InstallEnvironment,
} from "../src/lib/homeScreen";

const iPhoneSafari = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const iPadAsMac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15";
const androidChrome = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";
const androidFirefox = "Mozilla/5.0 (Android 16; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0";
const desktopChrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";

const environment = (overrides: Partial<InstallEnvironment>): InstallEnvironment => ({
  userAgent: desktopChrome,
  maxTouchPoints: 0,
  displayModeStandalone: false,
  navigatorStandalone: false,
  nativePromptCaptured: false,
  installedDuringVisit: false,
  ...overrides,
});

describe("how this browser can install Haoly", () => {
  it.each([
    ["iPhone Safari", { userAgent: iPhoneSafari, maxTouchPoints: 5 }, "ios"],
    ["iPadOS reporting as a Mac with touch", { userAgent: iPadAsMac, maxTouchPoints: 5 }, "ios"],
    ["a real Mac without touch", { userAgent: iPadAsMac, maxTouchPoints: 0 }, "none"],
    ["Chrome on iPhone", { userAgent: iPhoneSafari.replace("Version/26.0", "CriOS/140.0"), maxTouchPoints: 5 }, "ios"],
    ["Firefox on iPhone", { userAgent: iPhoneSafari.replace("Version/26.0", "FxiOS/140.0"), maxTouchPoints: 5 }, "none"],
    ["Instagram on iPhone", { userAgent: `${iPhoneSafari} Instagram 350.0`, maxTouchPoints: 5 }, "none"],
    ["Facebook on iPhone", { userAgent: `${iPhoneSafari} [FBAN/FBIOS;FBAV/450.0]`, maxTouchPoints: 5 }, "none"],
    ["an iPhone web view without the Safari token", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", maxTouchPoints: 5 }, "none"],
    ["Firefox on Android", { userAgent: androidFirefox, maxTouchPoints: 5 }, "android-menu"],
    ["Android Chrome before the browser announces installability", { userAgent: androidChrome, maxTouchPoints: 5 }, "none"],
    ["an Android web view", { userAgent: androidChrome.replace("Pixel 9)", "Pixel 9; wv)"), maxTouchPoints: 5 }, "none"],
    ["Chrome on Android once it announced installability", { userAgent: androidChrome, nativePromptCaptured: true }, "native"],
    ["a computer that announced installability", { nativePromptCaptured: true }, "native"],
    ["Instagram on Android even with an announcement", { userAgent: `${androidChrome} Instagram 350.0`, nativePromptCaptured: true }, "none"],
    ["display-mode standalone", { userAgent: androidChrome, nativePromptCaptured: true, displayModeStandalone: true }, "installed"],
    ["iOS Home Screen app", { userAgent: iPhoneSafari, navigatorStandalone: true }, "installed"],
    ["an install completed during this visit", { userAgent: androidChrome, installedDuringVisit: true }, "installed"],
  ] as const)("%s is %s", (_name, overrides, kind) => {
    expect(detectInstallKind(environment(overrides))).toBe(kind);
  });
});

describe("install capability store", () => {
  beforeEach(() => {
    resetInstallStateForTests();
    window.localStorage.clear();
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function installEvent(outcome: "accepted" | "dismissed" = "accepted") {
    const event = new Event("beforeinstallprompt", { cancelable: true });
    const prompt = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    Object.assign(event, { prompt, userChoice: Promise.resolve({ outcome }) });
    return { event, prompt };
  }

  it("keeps the browser's early install event until someone asks for it", async () => {
    captureInstallEvents();
    const { event, prompt } = installEvent();
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(getInstallState().kind).toBe("native");
    expect(prompt).not.toHaveBeenCalled();
    await expect(requestNativeInstall()).resolves.toBe("accepted");
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(getInstallState().kind).toBe("installed");
  });

  it("remembers a declined native window and keeps offering the menu entry", async () => {
    captureInstallEvents();
    window.dispatchEvent(installEvent("dismissed").event);
    await expect(requestNativeInstall()).resolves.toBe("dismissed");
    expect(window.localStorage.getItem(HOME_SCREEN_HINT_DISMISSED_KEY)).toBe("1");
    expect(getInstallState()).toEqual({ kind: "native", dismissed: true });
  });

  it("drops an event the browser refuses to reuse", async () => {
    captureInstallEvents();
    const { event, prompt } = installEvent();
    prompt.mockRejectedValue(new Error("Already used"));
    window.dispatchEvent(event);
    await expect(requestNativeInstall()).resolves.toBe("unavailable");
    expect(getInstallState().kind).toBe("none");
    await expect(requestNativeInstall()).resolves.toBe("unavailable");
  });

  it("hides everything once the browser reports the app installed", () => {
    captureInstallEvents();
    window.dispatchEvent(installEvent().event);
    window.dispatchEvent(new Event("appinstalled"));
    expect(getInstallState().kind).toBe("installed");
  });

  it("respects a dismissal saved on an earlier visit", () => {
    window.localStorage.setItem(HOME_SCREEN_HINT_DISMISSED_KEY, "1");
    refreshInstallStateForTests();
    expect(getInstallState().dismissed).toBe(true);
  });

  it("keeps a dismissal for the visit when the browser blocks storage", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
    expect(() => rememberInstallDismissed()).not.toThrow();
    expect(getInstallState().dismissed).toBe(true);
  });
});

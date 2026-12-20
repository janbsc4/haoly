// @vitest-environment node
import { readFileSync } from "node:fs";
import { MORPH_SECONDS, pickIphone, recordingStats } from "../scripts/ios_safari_check.mjs";

const device = (name: string, udid = name, isAvailable = true) => ({ name, udid, isAvailable, state: "Shutdown" });

const simctlList = {
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-18-6": [device("iPhone 16 Pro", "old-pro"), device("iPhone 16e", "old-e")],
    "com.apple.CoreSimulator.SimRuntime.iOS-26-1": [device("iPad Air 11-inch (M3)"), device("iPhone 17", "new-base"), device("iPhone 17 Pro", "new-pro"), device("iPhone 17 Pro Max", "new-max")],
    "com.apple.CoreSimulator.SimRuntime.watchOS-26-1": [device("Apple Watch Series 11 (46mm)")],
  },
};

describe("iPhone Safari check simulator choice", () => {
  it("records on an iPhone Pro from the newest iOS runtime", () => {
    expect(pickIphone(simctlList)).toEqual({ udid: "new-pro", name: "iPhone 17 Pro", ios: "26.1" });
  });

  it("falls back to any iPhone when the newest runtime has no Pro", () => {
    const list = { devices: { "com.apple.CoreSimulator.SimRuntime.iOS-26-0": [device("iPhone Air", "air")] } };
    expect(pickIphone(list)).toEqual({ udid: "air", name: "iPhone Air", ios: "26.0" });
  });

  it("uses a named device, searching older runtimes when needed", () => {
    expect(pickIphone(simctlList, "iPhone 16e")).toEqual({ udid: "old-e", name: "iPhone 16e", ios: "18.6" });
  });

  it("skips unavailable devices and compares versions numerically", () => {
    const list = {
      devices: {
        "com.apple.CoreSimulator.SimRuntime.iOS-9-3": [device("iPhone 6s", "nine")],
        "com.apple.CoreSimulator.SimRuntime.iOS-10-0": [device("iPhone 7 Pro", "broken", false), device("iPhone 7", "ten")],
      },
    };
    expect(pickIphone(list).udid).toBe("ten");
  });

  it("explains when no simulator fits", () => {
    expect(() => pickIphone({ devices: {} })).toThrow("No iPhone simulator is available.");
    expect(() => pickIphone(simctlList, "iPhone 99")).toThrow('No available simulator is named "iPhone 99".');
  });
});

describe("iPhone Safari check recording stats", () => {
  it("measures the frame rate only while the screen changes", () => {
    // simctl writes frames on change only: two bursts at about 12 fps, a still second between them.
    const times = [0, 0.083, 0.167, 0.25, 1.25, 1.333, 1.417];
    expect(recordingStats(times)).toEqual({ frames: 7, framesPerSecond: 12 });
  });

  it("reports no rate for a recording with no motion", () => {
    expect(recordingStats([0])).toEqual({ frames: 1, framesPerSecond: 0 });
    expect(recordingStats([0, 3, 9])).toEqual({ frames: 3, framesPerSecond: 0 });
  });
});

describe("iPhone Safari check timing", () => {
  it("waits as long as the app's card morph lasts", () => {
    const css = readFileSync("src/styles/global.css", "utf8");
    const morph = /::view-transition-group\(main-card\)\s*\{[^}]*animation-duration:\s*(\d+)ms/.exec(css);
    expect(Number(morph?.[1]) / 1000).toBe(MORPH_SECONDS);
  });
});

// @vitest-environment node
import { readFileSync } from "node:fs";
import { MORPH_SECONDS, recordingStats } from "../scripts/phone_check.mjs";

describe("phone browser check recording stats", () => {
  it("measures the frame rate only while the screen changes", () => {
    // Both recorders write frames on change only: two bursts at about 12 fps, a still second between them.
    const times = [0, 0.083, 0.167, 0.25, 1.25, 1.333, 1.417];
    expect(recordingStats(times)).toEqual({ frames: 7, framesPerSecond: 12 });
  });

  it("reports no rate for a recording with no motion", () => {
    expect(recordingStats([0])).toEqual({ frames: 1, framesPerSecond: 0 });
    expect(recordingStats([0, 3, 9])).toEqual({ frames: 3, framesPerSecond: 0 });
  });
});

describe("phone browser check timing", () => {
  it("waits as long as the app's card morph lasts", () => {
    const css = readFileSync("src/styles/global.css", "utf8");
    const morph = /::view-transition-group\(main-card\)\s*\{[^}]*animation-duration:\s*(\d+)ms/.exec(css);
    expect(Number(morph?.[1]) / 1000).toBe(MORPH_SECONDS);
  });
});

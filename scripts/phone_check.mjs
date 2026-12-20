// The scenario both phone browser checks record: the study app switching
// tabs from a slightly scrolled page, once at normal speed and once with
// view transitions slowed down, then every recorded frame cut out of the
// video. Some glitches show only in a phone browser and only for the length
// of an animation (issue #6), so unit tests and still screenshots miss them.
// ios_safari_check.mjs and android_chrome_check.mjs start the browser and
// the screen recorder, and hand this module a driver that runs page code.
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

// Enough to slide the header under the status bar, where 7089e1f's bug cut it off.
const SCROLL_PX = 48;
// The longest view transition in the app: the card morph in global.css.
export const MORPH_SECONDS = 0.28;
// Between a finger's touch and the click it becomes.
const TAP_SECONDS = 0.1;
// Long enough for a viewer to see each state settle in the recording.
const SETTLE_SECONDS = 1.2;
// Half the phone's resolution, rounded to even sizes for H.264.
const HALF_SIZE = "scale=trunc(iw/4)*2:-2";

// Page-side steps. They run in the phone's browser, and tests run them
// against the real app in jsdom, so a renamed class or a changed tab bar
// fails a unit test instead of the next recording. Each one's source is sent
// on its own, so they name everything through globalThis and repeat the
// tab selector instead of sharing a constant.

export function appLoaded() {
  const tabs = globalThis.document.querySelector(".view-tabs");
  return Boolean(tabs) && !tabs.hasAttribute("inert");
}

export function tabLabels() {
  return [...globalThis.document.querySelectorAll(".view-tabs button")]
    .map((tab) => tab.querySelector("span:not(.count-pill)").textContent.trim());
}

// A tap is a touch, then a click about 100 ms later. Both come from script,
// so both browsers get the same tap: touches that safaridriver synthesizes
// on the CI simulator landed about a tab bar's height too high and slowly
// enough to select text instead. The touch matters because Converse starts
// loading the chat on pointerdown.
export function touchTab(index) {
  const tab = globalThis.document.querySelectorAll(".view-tabs button")[index];
  tab.dispatchEvent(new globalThis.PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true }));
}

export function clickTab(index) {
  globalThis.document.querySelectorAll(".view-tabs button")[index].click();
}

function collectErrors() {
  const report = (globalThis.__phoneCheck = { errors: [], skipped: [], slowed: 0 });
  globalThis.addEventListener("error", (event) => report.errors.push(String(event.message)));
  globalThis.addEventListener("unhandledrejection", (event) => report.errors.push(String(event.reason)));
}

// Slows every view transition by the given factor, keeping the app's own
// timing, so a glitch shorter than the recording's frame interval still
// spans many frames. Counts the slowed animations so a no-op shows up, and
// notes skipped transitions rather than letting them look like app errors.
function slowViewTransitions(factor) {
  const { document } = globalThis;
  const report = globalThis.__phoneCheck;
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = (update) => {
    const transition = start(update);
    transition.ready.then(() => {
      for (const animation of document.getAnimations()) {
        if (!animation.effect?.pseudoElement?.startsWith("::view-transition")) continue;
        animation.playbackRate = 1 / factor;
        report.slowed += 1;
      }
    }, (reason) => report.skipped.push(String(reason)));
    return transition;
  };
}

function scrollSlightly(pixels) {
  globalThis.scrollTo(0, pixels);
  return globalThis.scrollY;
}

function pageReport() {
  return globalThis.__phoneCheck;
}

/**
 * Turns a page-side step into a script body for `driver.execute(script,
 * args)`, which runs it like WebDriver's Execute Script: as a function body,
 * with the arguments in `arguments`, returning its result.
 */
export const inPage = (helper) => `return (${helper})(...arguments);`;

async function waitFor(driver, script, what, timeoutMs = 30_000) {
  const deadline = performance.now() + timeoutMs;
  while (!(await driver.execute(script))) {
    if (performance.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await sleep(250);
  }
}

/** Opens the study app and starts collecting its uncaught errors. Returns the tab labels. */
async function openStudyApp(driver, url) {
  await driver.navigate(url);
  await waitFor(driver, inPage(appLoaded), "the study app to load");
  await driver.execute(inPage(collectErrors));
  return driver.execute(inPage(tabLabels));
}

const speedLabel = (speed) => (speed === 1 ? "normal speed" : `${speed}x slower`);

/**
 * Opens the study app, starts the recorder once it is up (a fresh device's
 * first page load is slow), then switches through every tab and back to the
 * first, each time from a slightly scrolled page: once at normal speed, once
 * with view transitions slowed down. `startRecording` resolves to an object
 * whose `stop()` resolves once the video is written. Returns the switches and
 * the page's report: uncaught errors, skipped transitions, slowed animations.
 */
export async function recordTabSwitches(driver, { url, slowdown, startRecording }) {
  const labels = await openStudyApp(driver, url);
  const order = [...labels.keys()].slice(1).concat(0);
  const switches = [];
  const recording = await startRecording();
  try {
    await sleep(SETTLE_SECONDS * 1000);
    for (const speed of [1, slowdown]) {
      if (speed > 1) await driver.execute(inPage(slowViewTransitions), [speed]);
      for (const index of order) {
        const scrollY = await driver.execute(inPage(scrollSlightly), [SCROLL_PX]);
        await sleep(400);
        switches.push({ tab: labels[index], speed, scrollY });
        console.log(`Switch to ${labels[index]}, transitions at ${speedLabel(speed)}, scrolled ${scrollY} px.`);
        await driver.execute(inPage(touchTab), [index]);
        await sleep(TAP_SECONDS * 1000);
        await driver.execute(inPage(clickTab), [index]);
        await sleep((MORPH_SECONDS * speed + SETTLE_SECONDS) * 1000);
      }
    }
    return { switches, report: await driver.execute(inPage(pageReport)) };
  } finally {
    await recording.stop();
  }
}

/**
 * Counts a recording's frames from their times in seconds, and the frame rate
 * while the screen was changing: both recorders write a frame only on a
 * change, so gaps of half a second or more are a still screen, not slow capture.
 */
export function recordingStats(frameTimes) {
  const intervals = frameTimes
    .slice(1)
    .map((time, index) => time - frameTimes[index])
    .filter((interval) => interval > 0 && interval < 0.5)
    .sort((a, b) => a - b);
  const median = intervals[Math.floor(intervals.length / 2)];
  return { frames: frameTimes.length, framesPerSecond: median ? Math.round(1 / median) : 0 };
}

// Keeps every frame, in order, with contact sheets of 48. On the CI
// simulator the video's clock drifts seconds from the page's, so frames
// can't be matched to taps by time; since the recorders write only changes,
// the full set stays small and each switch shows up as a run of frames.
async function cutFrames(video, outDir) {
  const ffmpeg = (...args) => run("ffmpeg", ["-v", "error", "-y", ...args]);
  await mkdir(join(outDir, "frames"), { recursive: true });
  await mkdir(join(outDir, "sheets"), { recursive: true });
  // Keep the recording's own timestamps: rounded to a guessed frame rate,
  // frames closer together than one tick would be dropped.
  const everyFrame = ["-fps_mode", "vfr", "-enc_time_base", "demux", "-vf", HALF_SIZE];
  await ffmpeg("-i", video, ...everyFrame, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(outDir, "recording.mp4"));
  await ffmpeg("-i", video, ...everyFrame, "-q:v", "4", join(outDir, "frames", "%04d.jpg"));
  await ffmpeg("-i", join(outDir, "frames", "%04d.jpg"), "-vf", "scale=180:-2,tile=8x6:padding=4:color=white", join(outDir, "sheets", "%02d.jpg"));
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "frame=pts_time", "-of", "csv=p=0", video]);
  // parseFloat: ffprobe adds a trailing comma to frames that carry side data.
  return recordingStats(stdout.trim().split("\n").map((line) => Number.parseFloat(line)));
}

const list = (title, items) => (items.length ? `${title}:\n\n${items.map((item) => `- ${item}`).join("\n")}\n` : `${title}: none.`);

function summary({ browser, url, switches, stats, report }) {
  const rows = switches.map(({ tab, speed, scrollY }, index) => `| ${index + 1} | ${tab} | ${speedLabel(speed)} | ${scrollY} px |`);
  return [
    `Recorded ${url} in ${browser}.`,
    "",
    "| Switch | To | Transition speed | Scrolled |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    `The recording has ${stats.frames} frames, about ${stats.framesPerSecond} per second while the screen changed. \`sheets/\` shows every one in order, 48 to a sheet.`,
    `Slowed view-transition animations: ${report.slowed}.`,
    list("Skipped view transitions", report.skipped),
    list("Uncaught page errors", report.errors),
    "",
  ].join("\n");
}

/**
 * Cuts the frames and contact sheets out of the video and writes result.json
 * and summary.md next to them. Fails the run only on uncaught page errors:
 * what the frames show is for a person to judge.
 */
export async function writeResults(outDir, { video, browser, url, switches, report }) {
  const stats = await cutFrames(video, outDir);
  const result = { browser, url, switches, stats, report };
  await writeFile(join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  const markdown = summary(result);
  await writeFile(join(outDir, "summary.md"), markdown);
  console.log(markdown);
  if (report.errors.length) process.exitCode = 1;
}

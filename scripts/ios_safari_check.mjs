// Records the study app in Safari on an iPhone simulator while it switches
// tabs from a slightly scrolled page, then keeps every recorded frame.
// Some glitches show only in iOS Safari and only for the length of an
// animation (issue #6), so unit tests, Chromium and still screenshots miss
// them. Needs macOS with Xcode, `sudo safaridriver --enable` and ffmpeg; the
// iPhone Safari check workflow runs it against a built site.
import { execFile, spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

const run = promisify(execFile);

const SAFARIDRIVER_PORT = 4444;
// Enough to slide the header under the status bar, where 7089e1f's bug cut it off.
const SCROLL_PX = 48;
// The longest view transition in the app: the card morph in global.css.
export const MORPH_SECONDS = 0.28;
// Between a finger's touch and the click it becomes.
const TAP_SECONDS = 0.1;
// Long enough for a viewer to see each state settle in the recording.
const SETTLE_SECONDS = 1.2;
// Half the simulator's resolution, rounded to even sizes for H.264.
const HALF_SIZE = "scale=trunc(iw/4)*2:-2";

/**
 * Picks the iPhone to record on from `xcrun simctl list devices available -j`:
 * the named one if given, otherwise an "iPhone <n> Pro" (the most common
 * screen shape) on the newest iOS runtime.
 */
export function pickIphone(simctlList, preferredName) {
  const runtimes = Object.entries(simctlList.devices)
    .map(([runtime, devices]) => ({ version: iosVersion(runtime), devices }))
    .filter(({ version }) => version !== null)
    .sort((a, b) => compareVersions(b.version, a.version));
  for (const { version, devices } of runtimes) {
    const iphones = devices.filter((device) => device.isAvailable && device.name.startsWith("iPhone"));
    const device = preferredName
      ? iphones.find((candidate) => candidate.name === preferredName)
      : (iphones.find((candidate) => /^iPhone \d+ Pro$/.test(candidate.name)) ?? iphones[0]);
    if (device) return { udid: device.udid, name: device.name, ios: version.join(".") };
  }
  throw new Error(preferredName ? `No available simulator is named "${preferredName}".` : "No iPhone simulator is available.");
}

function iosVersion(runtime) {
  const match = /SimRuntime\.iOS-([\d-]+)$/.exec(runtime);
  return match ? match[1].split("-").map(Number) : null;
}

function compareVersions(a, b) {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] ?? 0) - (b[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** A minimal W3C WebDriver client: just the commands the scenario uses. */
function webDriver(serverUrl) {
  let sessionUrl = "";
  async function command(method, path, body) {
    const url = `${sessionUrl || serverUrl}${path}`;
    const response = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`WebDriver ${method} ${url} failed: ${value?.error}: ${value?.message}`);
    return value;
  }
  return {
    async start(capabilities) {
      const session = await command("POST", "/session", { capabilities: { alwaysMatch: capabilities } });
      sessionUrl = `${serverUrl}/session/${session.sessionId}`;
      return session.capabilities;
    },
    navigate: (url) => command("POST", "/url", { url }),
    execute: (script, args = []) => command("POST", "/execute/sync", { script, args }),
    quit: () => command("DELETE", ""),
  };
}

// Page-side steps. They run in Safari through WebDriver, and tests run them
// against the real app in jsdom, so a renamed class or a changed tab bar
// fails a unit test instead of the next macOS run. Each one's source is sent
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

// A tap is a touch, then a click about 100 ms later. Both come from script:
// touches that safaridriver synthesizes on the CI simulator landed about a
// tab bar's height too high and slowly enough to select text instead. The
// touch matters because Converse starts loading the chat on pointerdown.
export function touchTab(index) {
  const tab = globalThis.document.querySelectorAll(".view-tabs button")[index];
  tab.dispatchEvent(new globalThis.PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true }));
}

export function clickTab(index) {
  globalThis.document.querySelectorAll(".view-tabs button")[index].click();
}

function collectErrors() {
  const report = (globalThis.__iosSafariCheck = { errors: [], skipped: [], slowed: 0 });
  globalThis.addEventListener("error", (event) => report.errors.push(String(event.message)));
  globalThis.addEventListener("unhandledrejection", (event) => report.errors.push(String(event.reason)));
}

// Slows every view transition by the given factor, keeping the app's own
// timing, so a glitch shorter than the recording's frame interval still
// spans many frames. Counts the slowed animations so a no-op shows up, and
// notes skipped transitions rather than letting them look like app errors.
function slowViewTransitions(factor) {
  const { document } = globalThis;
  const report = globalThis.__iosSafariCheck;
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
  return globalThis.__iosSafariCheck;
}

// WebDriver runs a function body; this calls the helper with its arguments.
const inPage = (helper) => `return (${helper})(...arguments);`;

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

/**
 * Switches through every tab and back to the first, each time from a
 * slightly scrolled page: once at normal speed, once with view transitions
 * slowed down. Calls `mark` just before each switch and returns the page's
 * report: uncaught errors, skipped transitions and slowed animations.
 */
async function switchThroughTabs(driver, { labels, slowdown, mark }) {
  const order = [...labels.keys()].slice(1).concat(0);
  await sleep(SETTLE_SECONDS * 1000);
  for (const speed of [1, slowdown]) {
    if (speed > 1) await driver.execute(inPage(slowViewTransitions), [speed]);
    for (const index of order) {
      const scrollY = await driver.execute(inPage(scrollSlightly), [SCROLL_PX]);
      await sleep(400);
      mark({ tab: labels[index], speed, scrollY });
      await driver.execute(inPage(touchTab), [index]);
      await sleep(TAP_SECONDS * 1000);
      await driver.execute(inPage(clickTab), [index]);
      await sleep((MORPH_SECONDS * speed + SETTLE_SECONDS) * 1000);
    }
  }
  return driver.execute(inPage(pageReport));
}

async function bootSimulator(device) {
  await run("xcrun", ["simctl", "boot", device.udid]).catch((error) => {
    if (!String(error.stderr).includes("Booted")) throw error;
  });
  await run("xcrun", ["simctl", "bootstatus", device.udid, "-b"]);
  // A fixed status bar keeps runs comparable frame by frame.
  await run("xcrun", ["simctl", "status_bar", device.udid, "override", "--time", "9:41", "--batteryState", "charged", "--batteryLevel", "100"]);
  // safaridriver also waits for Simulator.app; starting it here keeps that
  // wait out of its 30 s session timeout.
  await run("open", ["-a", "Simulator", "--args", "-CurrentDeviceUDID", device.udid]);
  // Safari's first-run tip would otherwise sit over the tab bar all run.
  await run("xcrun", ["simctl", "spawn", device.udid, "defaults", "write", "-g", "com.apple.TipKit.HideAllTips", "-bool", "true"]);
}

async function startSafariDriver() {
  const driverProcess = spawn("safaridriver", ["-p", String(SAFARIDRIVER_PORT)], { stdio: "inherit" });
  const stop = () => new Promise((stopped) => {
    if (driverProcess.exitCode !== null) return stopped();
    driverProcess.once("exit", stopped);
    driverProcess.kill();
  });
  const serverUrl = `http://localhost:${SAFARIDRIVER_PORT}`;
  // Right after a simulator boots, the runner can take well over 15 s to start it.
  const deadline = performance.now() + 90_000;
  for (;;) {
    try {
      if ((await fetch(`${serverUrl}/status`)).ok) return { driver: webDriver(serverUrl), stop };
    } catch {
      // Not listening yet.
    }
    if (driverProcess.exitCode !== null || performance.now() > deadline) {
      await stop();
      throw new Error("safaridriver did not start. Run `sudo safaridriver --enable` first.");
    }
    await sleep(500);
  }
}

// On a just-booted simulator, safaridriver often gives up after 30 s
// "finding or launching a compatible remote Safari", and sometimes exits
// when it does. Safari is launched first, and each attempt gets a fresh
// safaridriver.
async function startSafari(device) {
  await run("xcrun", ["simctl", "launch", device.udid, "com.apple.mobilesafari"]);
  const capabilities = { browserName: "safari", platformName: "iOS", "safari:useSimulator": true, "safari:deviceUDID": device.udid };
  for (let attempt = 1; ; attempt += 1) {
    const safari = await startSafariDriver();
    try {
      await safari.driver.start(capabilities);
      return safari;
    } catch (error) {
      await safari.stop();
      if (attempt === 4) throw error;
      console.log(`Retrying the Safari session after: ${error.message}`);
      await sleep(10_000);
    }
  }
}

async function startRecording(device, file) {
  const recorder = spawn("xcrun", ["simctl", "io", device.udid, "recordVideo", "--codec=h264", "--force", file]);
  await new Promise((resolveStarted, reject) => {
    let output = "";
    const watch = (chunk) => {
      output += chunk;
      if (output.includes("Recording started")) resolveStarted();
    };
    recorder.stdout.on("data", watch);
    recorder.stderr.on("data", watch);
    recorder.on("exit", (code) => reject(new Error(`recordVideo exited with ${code}: ${output}`)));
  });
  return {
    stop: () => new Promise((stopped) => {
      if (recorder.exitCode !== null) return stopped();
      recorder.on("exit", stopped);
      // SIGINT lets simctl finish writing the file.
      recorder.kill("SIGINT");
    }),
  };
}

/**
 * Counts a recording's frames from their times in seconds, and the frame rate
 * while the screen was changing: simctl writes a frame only on a change, so
 * gaps of half a second or more are a still screen, not slow capture.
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
// can't be matched to taps by time; since simctl records only changes, the
// full set stays small and each switch shows up as a run of frames.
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

const speedLabel = (speed) => (speed === 1 ? "normal speed" : `${speed}x slower`);

function summary({ device, url, switches, stats, report }) {
  const rows = switches.map(({ tab, speed, scrollY }, index) => `| ${index + 1} | ${tab} | ${speedLabel(speed)} | ${scrollY} px |`);
  return [
    `Recorded ${url} in Safari on ${device.name}, iOS ${device.ios}.`,
    "",
    "| Switch | To | Transition speed | Scrolled |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    `The simulator wrote ${stats.frames} frames, about ${stats.framesPerSecond} per second while the screen changed. \`sheets/\` shows every one in order, 48 to a sheet.`,
    `Slowed view-transition animations: ${report.slowed}.`,
    list("Skipped view transitions", report.skipped),
    list("Uncaught page errors", report.errors),
    "",
  ].join("\n");
}

async function main() {
  const { values } = parseArgs({
    options: {
      url: { type: "string", default: "http://localhost:4321/study/en/" },
      out: { type: "string", default: "ios-safari" },
      device: { type: "string" },
      slowdown: { type: "string", default: "10" },
    },
  });
  const outDir = resolve(values.out);
  await mkdir(outDir, { recursive: true });
  const { stdout } = await run("xcrun", ["simctl", "list", "devices", "available", "-j"]);
  const device = pickIphone(JSON.parse(stdout), values.device);
  console.log(`Booting ${device.name} (iOS ${device.ios}).`);
  await bootSimulator(device);

  const switches = [];
  let report;
  const video = join(outDir, "recording.mov");
  const safari = await startSafari(device);
  try {
    // Record only once the app is up: a fresh simulator's first page load is slow.
    const labels = await openStudyApp(safari.driver, values.url);
    const recording = await startRecording(device, video);
    try {
      report = await switchThroughTabs(safari.driver, {
        labels,
        slowdown: Number(values.slowdown),
        mark: (tabSwitch) => {
          switches.push(tabSwitch);
          console.log(`Switch to ${tabSwitch.tab}, transitions at ${speedLabel(tabSwitch.speed)}, scrolled ${tabSwitch.scrollY} px.`);
        },
      });
    } finally {
      await recording.stop();
    }
    await safari.driver.quit();
  } finally {
    await safari.stop();
  }

  const stats = await cutFrames(video, outDir);
  const result = { device, url: values.url, switches, stats, report };
  await writeFile(join(outDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  const markdown = summary(result);
  await writeFile(join(outDir, "summary.md"), markdown);
  console.log(markdown);
  if (report.errors.length) process.exitCode = 1;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  await main();
}

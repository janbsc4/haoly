// Records the study app in Safari on an iPhone simulator while it switches
// tabs from a slightly scrolled page, then cuts frames around every switch.
// Some glitches show only in iOS Safari and only for the length of an
// animation (issue #6), so unit tests, Chromium and still screenshots miss
// them. Needs macOS with Xcode, `sudo safaridriver --enable` and ffmpeg; the
// iPhone Safari check workflow runs it against a built site.
import { execFile, spawn } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";

const run = promisify(execFile);

const SAFARIDRIVER_PORT = 4444;
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
// Enough to slide the header under the status bar, where 7089e1f's bug cut it off.
const SCROLL_PX = 48;
// The longest view transition in the app (the card morph).
const MORPH_SECONDS = 0.28;
// Long enough for a viewer to see each state settle in the recording.
const SETTLE_SECONDS = 1.2;
const FRAMES_BEFORE_SECONDS = 0.3;
const FRAMES_AFTER_SECONDS = 1;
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
export function webDriver(serverUrl) {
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
    findAll: async (selector) =>
      (await command("POST", "/elements", { using: "css selector", value: selector })).map((element) => element[ELEMENT]),
    // Safari on iOS turns mouse input into a single-finger tap. Unlike Element
    // Click, Perform Actions does not scroll the element into view first,
    // which would undo the scroll the scenario sets up.
    tap: (element) =>
      command("POST", "/actions", {
        actions: [{
          type: "pointer",
          id: "finger",
          parameters: { pointerType: "mouse" },
          actions: [
            { type: "pointerMove", duration: 0, origin: { [ELEMENT]: element }, x: 0, y: 0 },
            { type: "pointerDown", button: 0 },
            { type: "pointerUp", button: 0 },
          ],
        }],
      }),
    quit: () => command("DELETE", ""),
  };
}

const APP_LOADED = `const tabs = document.querySelector(".view-tabs"); return Boolean(tabs) && !tabs.inert;`;

const TAB_LABELS = `return [...document.querySelectorAll(".view-tabs button")]
  .map((tab) => tab.querySelector("span:not(.count-pill)").textContent.trim());`;

const COLLECT_ERRORS = `window.__iosSafariCheckErrors = [];
  addEventListener("error", (event) => window.__iosSafariCheckErrors.push(String(event.message)));
  addEventListener("unhandledrejection", (event) => window.__iosSafariCheckErrors.push(String(event.reason)));`;

// Slows every view transition by the given factor, keeping the app's own
// timing, so a glitch shorter than the recording's frame interval still
// spans many frames. Counts the slowed animations so a no-op shows up.
const SLOW_VIEW_TRANSITIONS = `const factor = arguments[0];
  const start = document.startViewTransition.bind(document);
  window.__iosSafariCheckSlowed = 0;
  document.startViewTransition = (update) => {
    const transition = start(update);
    transition.ready.then(() => {
      for (const animation of document.getAnimations()) {
        if (!animation.effect?.pseudoElement?.startsWith("::view-transition")) continue;
        animation.playbackRate = 1 / factor;
        window.__iosSafariCheckSlowed += 1;
      }
    });
    return transition;
  };`;

const SCROLL_SLIGHTLY = `window.scrollTo(0, ${SCROLL_PX}); return window.scrollY;`;

async function waitFor(driver, script, what, timeoutMs = 30_000) {
  const deadline = performance.now() + timeoutMs;
  while (!(await driver.execute(script))) {
    if (performance.now() > deadline) throw new Error(`Timed out waiting for ${what}.`);
    await sleep(250);
  }
}

/**
 * Opens the study app, then taps through every tab and back to the first,
 * each time from a slightly scrolled page: once at normal speed, once with
 * view transitions slowed down. Calls `mark` just before each tap and
 * returns the page's uncaught errors.
 */
export async function runTabScenario(driver, { url, slowdown, mark }) {
  await driver.navigate(url);
  await waitFor(driver, APP_LOADED, "the study app to load");
  await driver.execute(COLLECT_ERRORS);
  const labels = await driver.execute(TAB_LABELS);
  const order = [...labels.keys()].slice(1).concat(0);
  await sleep(SETTLE_SECONDS * 1000);
  for (const speed of [1, slowdown]) {
    if (speed > 1) await driver.execute(SLOW_VIEW_TRANSITIONS, [speed]);
    for (const index of order) {
      const scrollY = await driver.execute(SCROLL_SLIGHTLY);
      await sleep(400);
      const tabs = await driver.findAll(".view-tabs button");
      mark({ tab: labels[index], speed, scrollY });
      await driver.tap(tabs[index]);
      await sleep((MORPH_SECONDS * speed + SETTLE_SECONDS) * 1000);
    }
  }
  return driver.execute("return window.__iosSafariCheckErrors;");
}

async function bootSimulator(device) {
  await run("xcrun", ["simctl", "boot", device.udid]).catch((error) => {
    if (!String(error.stderr).includes("Booted")) throw error;
  });
  await run("xcrun", ["simctl", "bootstatus", device.udid, "-b"]);
  // A fixed status bar keeps runs comparable frame by frame.
  await run("xcrun", ["simctl", "status_bar", device.udid, "override", "--time", "9:41", "--batteryState", "charged", "--batteryLevel", "100"]);
}

async function startSafariDriver() {
  const driverProcess = spawn("safaridriver", ["-p", String(SAFARIDRIVER_PORT)], { stdio: "inherit" });
  const serverUrl = `http://localhost:${SAFARIDRIVER_PORT}`;
  const deadline = performance.now() + 15_000;
  for (;;) {
    try {
      if ((await fetch(`${serverUrl}/status`)).ok) return { driver: webDriver(serverUrl), stop: () => driverProcess.kill() };
    } catch {
      // Not listening yet.
    }
    if (performance.now() > deadline) throw new Error("safaridriver did not start. Run `sudo safaridriver --enable` first.");
    await sleep(250);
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
  const startedAt = performance.now();
  return {
    seconds: () => (performance.now() - startedAt) / 1000,
    stop: () => new Promise((stopped) => {
      recorder.on("exit", stopped);
      // SIGINT lets simctl finish writing the file.
      recorder.kill("SIGINT");
    }),
  };
}

function transitionName(transition, index) {
  const speed = transition.speed === 1 ? "normal" : `slow-x${transition.speed}`;
  const tab = transition.tab.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return `${String(index + 1).padStart(2, "0")}-${speed}-${tab}`;
}

// Cuts frames around each tap, plus one contact sheet per tap. At normal
// speed every captured frame is kept, so the count shows the real frame rate.
async function cutFrames(video, transitions, outDir) {
  const ffmpeg = (...args) => run("ffmpeg", ["-v", "error", "-y", ...args]);
  await mkdir(join(outDir, "sheets"), { recursive: true });
  await ffmpeg("-i", video, "-vf", HALF_SIZE, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(outDir, "recording.mp4"));
  for (const [index, transition] of transitions.entries()) {
    const name = transitionName(transition, index);
    const frameDir = join(outDir, "frames", name);
    await mkdir(frameDir, { recursive: true });
    const start = Math.max(0, transition.at - FRAMES_BEFORE_SECONDS);
    const duration = FRAMES_BEFORE_SECONDS + MORPH_SECONDS * transition.speed + FRAMES_AFTER_SECONDS;
    const rate = transition.speed === 1 ? ["-fps_mode", "passthrough", "-vf", HALF_SIZE] : ["-vf", `fps=10,${HALF_SIZE}`];
    await ffmpeg("-ss", String(start), "-t", String(duration), "-i", video, ...rate, "-q:v", "4", join(frameDir, "%03d.jpg"));
    transition.frames = (await readdir(frameDir)).length;
    transition.framesPerSecond = Math.round(transition.frames / duration);
    const rows = Math.ceil(transition.frames / 8);
    await ffmpeg("-i", join(frameDir, "%03d.jpg"), "-vf", `scale=180:-2,tile=8x${rows}:padding=4:color=white`, "-frames:v", "1", join(outDir, "sheets", `${name}.jpg`));
  }
}

function summary({ device, url, transitions, errors, slowed }) {
  const rows = transitions.map((transition, index) =>
    `| ${transitionName(transition, index)} | ${transition.at.toFixed(2)} s | ${transition.scrollY} px | ${transition.frames} (${transition.framesPerSecond}/s) |`);
  return [
    `Recorded ${url} in Safari on ${device.name}, iOS ${device.ios}.`,
    "",
    "| Tap | At | Scrolled | Frames kept |",
    "| --- | --- | --- | --- |",
    ...rows,
    "",
    `Slowed view-transition animations: ${slowed}.`,
    errors.length ? `Uncaught page errors:\n\n${errors.map((error) => `- ${error}`).join("\n")}` : "No uncaught page errors.",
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

  const safari = await startSafariDriver();
  const transitions = [];
  let errors;
  let slowed;
  const video = join(outDir, "recording.mov");
  try {
    await safari.driver.start({ browserName: "safari", platformName: "iOS", "safari:useSimulator": true, "safari:deviceUDID": device.udid });
    const recording = await startRecording(device, video);
    try {
      errors = await runTabScenario(safari.driver, {
        url: values.url,
        slowdown: Number(values.slowdown),
        mark: (transition) => {
          transitions.push({ ...transition, at: recording.seconds() });
          console.log(`Tap ${transition.tab} at ${transition.speed}x speed, scrolled ${transition.scrollY} px.`);
        },
      });
      slowed = await safari.driver.execute("return window.__iosSafariCheckSlowed ?? 0;");
    } finally {
      await recording.stop();
    }
    await safari.driver.quit();
  } finally {
    safari.stop();
  }

  await cutFrames(video, transitions, outDir);
  await writeFile(join(outDir, "transitions.json"), `${JSON.stringify({ device, url: values.url, transitions, errors, slowed }, null, 2)}\n`);
  const report = summary({ device, url: values.url, transitions, errors, slowed });
  await writeFile(join(outDir, "summary.md"), report);
  console.log(report);
  if (errors.length) process.exitCode = 1;
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  await main();
}

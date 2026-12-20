// Records the study app in Chrome on an Android emulator, with the scenario
// in phone_check.mjs. Needs a booted emulator on adb, ffmpeg, and the site
// served on the host's port 4321; the phone browser check workflow starts
// the emulator and runs this against a built site. Chrome is driven over
// its DevTools socket rather than chromedriver, which would have to match
// the Chrome version baked into the system image.
import { execFile, spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { recordTabSwitches, writeResults } from "./phone_check.mjs";

const run = promisify(execFile);
const adb = (...args) => run("adb", args);

const DEVTOOLS_PORT = 9222;
const CHROME = "com.android.chrome";
const VIDEO_ON_DEVICE = "/sdcard/recording.mp4";
// Large enough for the software encoder to keep up on a CI emulator, which
// renders without a GPU and shares its CPUs with Chrome.
const RECORDING_LONG_SIDE = 1600;

/**
 * The size to record at, from `adb shell wm size`: the screen's own shape,
 * shrunk to a long side of at most 1600 pixels, in even numbers for H.264.
 */
export function recordingSize(wmSizeOutput) {
  const lines = wmSizeOutput.trim().split("\n");
  // An override, if set, is listed after the physical size and wins.
  const match = /(\d+)x(\d+)/.exec(lines.at(-1));
  if (!match) throw new Error(`Unexpected \`wm size\` output: ${wmSizeOutput}`);
  const [width, height] = [Number(match[1]), Number(match[2])];
  const scale = Math.min(1, RECORDING_LONG_SIDE / Math.max(width, height));
  const even = (pixels) => Math.round((pixels * scale) / 2) * 2;
  return `${even(width)}x${even(height)}`;
}

/**
 * Picks the tab to drive from Chrome's DevTools target list: the one showing
 * the app's origin, or else the first page, since Chrome may still be on the
 * address it was launched with.
 */
export function pickPage(targets, appUrl) {
  const pages = targets.filter((target) => target.type === "page");
  const { origin } = new URL(appUrl);
  const page = pages.find((target) => target.url.startsWith(origin)) ?? pages[0];
  if (!page) throw new Error("Chrome has no open tab to drive.");
  return page.webSocketDebuggerUrl;
}

/**
 * A minimal Chrome DevTools Protocol client for one tab: just the commands
 * the scenario uses. `execute` runs a script like WebDriver's Execute
 * Script, so both browsers take the same page-side steps.
 */
async function devTools(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  await new Promise((opened, failed) => {
    socket.addEventListener("open", opened, { once: true });
    socket.addEventListener("error", () => failed(new Error(`Could not connect to ${webSocketUrl}.`)), { once: true });
  });
  let lastId = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.method) {
      const fired = listeners.get(message.method);
      listeners.delete(message.method);
      return fired?.();
    }
    const { resolve: answer, reject, method } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(`DevTools ${method} failed: ${message.error.message}`));
    else answer(message.result);
  });
  socket.addEventListener("close", () => {
    for (const { reject, method } of pending.values()) reject(new Error(`DevTools closed during ${method}.`));
  });
  const send = (method, params = {}) => new Promise((answer, reject) => {
    lastId += 1;
    pending.set(lastId, { resolve: answer, reject, method });
    socket.send(JSON.stringify({ id: lastId, method, params }));
  });
  const next = (event) => new Promise((fired) => listeners.set(event, fired));

  await send("Page.enable");
  return {
    async navigate(url) {
      const loaded = next("Page.loadEventFired");
      await send("Page.navigate", { url });
      await loaded;
    },
    async execute(script, args = []) {
      const { result, exceptionDetails } = await send("Runtime.evaluate", {
        expression: `(function () { ${script} }).apply(null, ${JSON.stringify(args)})`,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(`Page script failed: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    },
    close: () => socket.close(),
  };
}

/**
 * Whether `adb shell dumpsys connectivity` shows a default network that has
 * passed Android's internet check. Network requests in the same dump can
 * list VALIDATED too, so only the default network's own line counts.
 */
export function defaultNetworkValidated(dumpsysOutput) {
  const network = /Active default network: (\d+)/.exec(dumpsysOutput)?.[1];
  if (!network) return false;
  const line = dumpsysOutput.split("\n").find((candidate) => candidate.includes(`NetworkAgentInfo{network{${network}}`));
  return /\bVALIDATED\b/.test(line ?? "");
}

// Chrome shows a "No internet connection" bar, then "Back online", over the
// top of the page until the emulator's network passes Android's check.
async function waitForNetwork() {
  const started = performance.now();
  while (performance.now() - started < 60_000) {
    const { stdout } = await adb("shell", "dumpsys", "connectivity");
    if (defaultNetworkValidated(stdout)) {
      console.log(`The emulator's network was up after ${Math.round((performance.now() - started) / 1000)} s.`);
      return;
    }
    await sleep(1000);
  }
  console.log("The emulator's network never passed Android's check; Chrome may show its offline bar.");
}

async function prepareDevice(appUrl) {
  await adb("wait-for-device");
  await adb("shell", "svc", "power", "stayon", "true");
  await waitForNetwork();
  // A fixed status bar keeps runs comparable frame by frame.
  await adb("shell", "settings", "put", "global", "sysui_demo_allowed", "1");
  for (const command of [
    ["enter"],
    ["clock", "-e", "hhmm", "0941"],
    ["battery", "-e", "level", "100", "-e", "plugged", "false"],
    ["network", "-e", "wifi", "show", "-e", "level", "4"],
    ["notifications", "-e", "visible", "false"],
  ]) {
    await adb("shell", "am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command", ...command);
  }
  // Chrome reads flags from this file when it is the debug app, which skips
  // its welcome screens on a fresh emulator.
  await adb("shell", "am", "force-stop", CHROME);
  await adb("shell", "am", "set-debug-app", "--persistent", CHROME);
  await adb("shell", "echo '_ --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line");
  // Android 13 and later would otherwise ask over the page.
  await adb("shell", "pm", "grant", CHROME, "android.permission.POST_NOTIFICATIONS").catch(() => {});
  // localhost, not the host's IP: the app needs a secure context.
  const { port } = new URL(appUrl);
  await adb("reverse", `tcp:${port}`, `tcp:${port}`);
}

/** Opens the app in Chrome and connects to its tab. Returns the driver and Chrome's version. */
async function startChrome(appUrl) {
  await adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", appUrl, CHROME);
  await adb("forward", `tcp:${DEVTOOLS_PORT}`, "localabstract:chrome_devtools_remote");
  const devToolsUrl = `http://localhost:${DEVTOOLS_PORT}`;
  // Chrome's first start on a fresh emulator is slow.
  const deadline = performance.now() + 120_000;
  for (;;) {
    try {
      const version = await (await fetch(`${devToolsUrl}/json/version`)).json();
      const targets = await (await fetch(`${devToolsUrl}/json/list`)).json();
      const driver = await devTools(pickPage(targets, appUrl));
      return { driver, chrome: version.Browser.replace("/", " ") };
    } catch (error) {
      if (performance.now() > deadline) throw new Error(`Chrome's DevTools socket did not answer: ${error.message}`, { cause: error });
    }
    await sleep(1000);
  }
}

async function emulatorDetails() {
  const { stdout: release } = await adb("shell", "getprop", "ro.build.version.release");
  const { stdout: size } = await adb("shell", "wm", "size");
  return { android: release.trim(), screen: /(\d+x\d+)/.exec(size.trim().split("\n").at(-1))[1] };
}

async function startRecording(file) {
  const { stdout: size } = await adb("shell", "wm", "size");
  const recorder = spawn("adb", ["shell", "screenrecord", "--verbose", "--size", recordingSize(size), "--bit-rate", "8000000", VIDEO_ON_DEVICE]);
  await new Promise((started, failed) => {
    let output = "";
    const watch = (chunk) => {
      output += chunk;
      if (output.includes("Content area")) started();
    };
    recorder.stdout.on("data", watch);
    recorder.stderr.on("data", watch);
    recorder.on("exit", (code) => failed(new Error(`screenrecord exited with ${code}: ${output}`)));
  });
  return {
    async stop() {
      if (recorder.exitCode === null) {
        const exited = new Promise((done) => recorder.once("exit", done));
        // SIGINT lets screenrecord finish writing the file.
        await adb("shell", "pkill", "-INT", "screenrecord");
        await exited;
      }
      await adb("pull", VIDEO_ON_DEVICE, file);
    },
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      url: { type: "string", default: "http://localhost:4321/study/en/" },
      out: { type: "string", default: "android-chrome" },
      slowdown: { type: "string", default: "10" },
    },
  });
  const outDir = resolve(values.out);
  await mkdir(outDir, { recursive: true });
  await prepareDevice(values.url);
  const device = await emulatorDetails();
  const { driver, chrome } = await startChrome(values.url);
  console.log(`Recording in ${chrome} on Android ${device.android}.`);

  const video = join(outDir, "screenrecord.mp4");
  let recorded;
  try {
    recorded = await recordTabSwitches(driver, {
      url: values.url,
      slowdown: Number(values.slowdown),
      startRecording: () => startRecording(video),
    });
  } finally {
    driver.close();
  }
  const browser = `${chrome} on an Android ${device.android} emulator, ${device.screen} screen`;
  await writeResults(outDir, { video, browser, url: values.url, ...recorded });
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  await main();
}

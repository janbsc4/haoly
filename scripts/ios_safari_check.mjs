// Records the study app in Safari on an iPhone simulator, with the scenario
// in phone_check.mjs. Needs macOS with Xcode, `sudo safaridriver --enable`
// and ffmpeg; the phone browser check workflow runs it against a built site.
import { execFile, spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs, promisify } from "node:util";
import { recordTabSwitches, writeResults } from "./phone_check.mjs";

const run = promisify(execFile);

const SAFARIDRIVER_PORT = 4444;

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
    actions: (body) => command("POST", "/actions", body),
    release: () => command("DELETE", "/actions"),
    quit: () => command("DELETE", ""),
  };
}

export async function bootSimulator(device) {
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
// when it does; on a slow runner it may not even answer within 90 s.
// Safari is launched first, and each attempt gets a fresh safaridriver.
export async function startSafari(device) {
  await run("xcrun", ["simctl", "launch", device.udid, "com.apple.mobilesafari"]);
  const capabilities = { browserName: "safari", platformName: "iOS", "safari:useSimulator": true, "safari:deviceUDID": device.udid };
  for (let attempt = 1; ; attempt += 1) {
    let safari;
    try {
      safari = await startSafariDriver();
      await safari.driver.start(capabilities);
      return safari;
    } catch (error) {
      // startSafariDriver stops its own process when it gives up.
      await safari?.stop();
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

  const video = join(outDir, "recording.mov");
  const safari = await startSafari(device);
  let recorded;
  try {
    recorded = await recordTabSwitches(safari.driver, {
      url: values.url,
      slowdown: Number(values.slowdown),
      startRecording: () => startRecording(device, video),
    });
    await safari.driver.quit();
  } finally {
    await safari.stop();
  }
  await writeResults(outDir, { video, browser: `Safari on ${device.name}, iOS ${device.ios}`, url: values.url, ...recorded });
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  await main();
}

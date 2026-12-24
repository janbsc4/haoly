// @vitest-environment node
import { defaultNetworkValidated, pickPage, recordingSize } from "../scripts/android_chrome_check.mjs";

describe("Android Chrome check recording size", () => {
  it("keeps the screen's shape at a long side of 1600 pixels", () => {
    expect(recordingSize("Physical size: 1080x2400\n")).toBe("720x1600");
  });

  it("uses an override size, which adb lists after the physical one", () => {
    expect(recordingSize("Physical size: 1440x3120\nOverride size: 1080x2340\n")).toBe("738x1600");
  });

  it("never scales a small screen up", () => {
    expect(recordingSize("Physical size: 720x1280")).toBe("720x1280");
  });

  it("explains output it can't read", () => {
    expect(() => recordingSize("error: no devices/emulators found")).toThrow("Unexpected `wm size` output");
  });
});

describe("Android Chrome check tab choice", () => {
  const page = (url: string, id = url) => ({ type: "page", url, webSocketDebuggerUrl: `ws://localhost:9222/devtools/page/${id}` });

  it("drives the tab showing the app", () => {
    const targets = [page("chrome-native://newtab/", "ntp"), { type: "service_worker", url: "http://localhost:4321/sw.js" }, page("http://localhost:4321/study/en/", "app")];
    expect(pickPage(targets, "http://localhost:4321/study/en/")).toBe("ws://localhost:9222/devtools/page/app");
  });

  it("falls back to the first tab while Chrome is still elsewhere", () => {
    expect(pickPage([page("about:blank", "blank")], "http://localhost:4321/study/en/")).toBe("ws://localhost:9222/devtools/page/blank");
  });

  it("explains when Chrome has no tab", () => {
    expect(() => pickPage([], "http://localhost:4321/study/en/")).toThrow("Chrome has no open tab to drive.");
  });
});

describe("Android Chrome check network wait", () => {
  const dump = (defaultNetwork: string, capabilities: string) => [
    `Active default network: ${defaultNetwork}`,
    "Current Networks:",
    `  NetworkAgentInfo{network{100}  ni{WIFI CONNECTED extra: }  nc{[ Transports: WIFI Capabilities: ${capabilities} ]}}`,
    "Network Requests:",
    "  uid/pid:10114/2345 activeRequest: null callbackRequest: 12 [NetworkRequest [ LISTEN id=12, [ Capabilities: INTERNET&VALIDATED ] ]]",
  ].join("\n");

  it("waits for the default network to pass Android's internet check", () => {
    expect(defaultNetworkValidated(dump("100", "INTERNET&NOT_RESTRICTED&TRUSTED&VALIDATED&NOT_ROAMING"))).toBe(true);
  });

  it("ignores VALIDATED in network requests while the default network is unchecked", () => {
    expect(defaultNetworkValidated(dump("100", "INTERNET&NOT_RESTRICTED&TRUSTED&NOT_ROAMING"))).toBe(false);
  });

  it("keeps waiting while there is no default network", () => {
    expect(defaultNetworkValidated(dump("none", "INTERNET&VALIDATED"))).toBe(false);
  });
});

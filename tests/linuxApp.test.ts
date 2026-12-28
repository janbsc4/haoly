import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LINUX_DOWNLOAD_URL, LINUX_VERSION } from "../src/lib/linuxMessages";
import { GET as publishedVersion } from "../src/pages/linux-app/version.json";

const folder = "linux/app";
const sources = readdirSync(folder)
  .filter((name) => /\.(cpp|h)$/.test(name))
  .map((name) => ({ name, code: readFileSync(join(folder, name), "utf8").replace(/^#include.*$/gm, "") }));

/** The copy as the app gets it, by its path: "decisions.missed". */
function exportedCopy() {
  const directory = mkdtempSync(join(tmpdir(), "haoly-copy-"));
  try {
    execFileSync("node", ["scripts/build_mac_data.mjs", "--publish", directory]);
    const content = JSON.parse(readFileSync(join(directory, "content.json"), "utf8")) as Record<string, string>;
    return (JSON.parse(content["library.json"]) as { strings: Record<"es" | "en", Record<string, unknown>> }).strings;
  } finally {
    rmSync(directory, { recursive: true });
  }
}

function find(copy: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], copy);
}

/** Every path that the code names, whole or up to a dot where it adds the rest: "summary.titles.". */
function namedPaths(code: string, sections: string[]) {
  const dotted = [...code.matchAll(/"([A-Za-z]+(?:\.[A-Za-z]+)*\.?)"/g)]
    .map((match) => match[1])
    .filter((path) => path.includes(".") && sections.includes(path.split(".")[0]));
  const single = [...code.matchAll(/core\.(?:text|copy|counted)\("([A-Za-z]+)"/g)].map((match) => match[1]);
  return [...dotted, ...single].map((path) => path.replace(/\.$/, ""));
}

describe("the Linux app", () => {
  it("still exports copy that installed apps need before they accept new content", { timeout: 30_000 }, () => {
    const strings = exportedCopy();
    // Mac up to 0.1.3 and Linux up to 0.1.4 show these; empty, they disappear from those apps too.
    const retired = [
      "stats.estimatedTemplate", "listening.description", "packs.intro",
      "chat.intro", "chat.emptyProgress", "chat.recapNote",
    ];
    for (const locale of ["es", "en"] as const) {
      expect(retired.filter((path) => find(strings[locale], path) !== ""), locale).toEqual([]);
    }
  });

  it("only names copy that the web app exports, in both languages", { timeout: 30_000 }, () => {
    const strings = exportedCopy();
    const named = sources.flatMap(({ name, code }) =>
      namedPaths(code, Object.keys(strings.es)).map((path) => ({ name, path })),
    );
    expect(named.length).toBeGreaterThan(150);
    for (const locale of ["es", "en"] as const) {
      expect(named.filter(({ path }) => find(strings[locale], path) === undefined), locale).toEqual([]);
    }
  });

  it("leaves its look to the desktop: no style sheets", () => {
    const styled = sources.filter(({ code }) => /setStyleSheet|\.qss\b/.test(code)).map(({ name }) => name);
    expect(styled).toEqual([]);
  });

  it("is never released as the latest, which Mac downloads and updates read", () => {
    const workflow = readFileSync(".github/workflows/linux-release.yml", "utf8");
    expect(workflow.match(/gh release create/g)).toHaveLength(1);
    expect(workflow).toMatch(/gh release create (?:.*\\\n)*.*--latest=false --prerelease/);
    expect(LINUX_DOWNLOAD_URL).not.toContain("/latest/");
  });

  it("reads its updates from where the website publishes the version it offers", async () => {
    expect(readFileSync("linux/Sources/HaolyBridge/AppUpdate.swift", "utf8")).toContain('"https://haoly.app/linux-app/version.json"');
    expect(await publishedVersion().json()).toEqual({ version: LINUX_VERSION, url: LINUX_DOWNLOAD_URL });
  });

  it("is released with the signature that installed apps ask for", () => {
    const workflow = readFileSync(".github/workflows/linux-release.yml", "utf8");
    const file = LINUX_DOWNLOAD_URL.split("/").at(-1)!;
    expect(workflow).toContain(`run: node linux/package/sign.mjs ${file}\n`);
    expect(workflow).toMatch(new RegExp(`gh release create .* ${file} ${file}\\.sig `));
  });

  it("is only signed with the key that installed apps know", () => {
    const directory = mkdtempSync(join(tmpdir(), "haoly-sign-"));
    try {
      const file = join(directory, "app");
      writeFileSync(file, "app");
      const raw = (key: { x?: string; d?: string }, part: "x" | "d") => Buffer.from(key[part]!, "base64url").toString("base64");
      const [own, other] = [generateKeyPairSync("ed25519"), generateKeyPairSync("ed25519")];
      const sign = (publicKey: typeof own.publicKey) =>
        spawnSync("node", ["linux/package/sign.mjs", file], {
          env: {
            ...process.env,
            MAC_UPDATE_PRIVATE_KEY: raw(own.privateKey.export({ format: "jwk" }), "d"),
            MAC_UPDATE_PUBLIC_KEY: raw(publicKey.export({ format: "jwk" }), "x"),
          },
        }).status;
      expect(sign(other.publicKey)).toBe(1);
      expect(readdirSync(directory)).toEqual(["app"]);
      expect(sign(own.publicKey)).toBe(0);
      const signature = Buffer.from(readFileSync(`${file}.sig`, "utf8"), "base64");
      expect(verify(null, Buffer.from("app"), own.publicKey, signature)).toBe(true);
    } finally {
      rmSync(directory, { recursive: true });
    }
  });

  it("comes with every license that it names", () => {
    const named = [...readFileSync("linux/package/licenses.txt", "utf8").matchAll(/licenses\/([\w.*-]*[\w*])/g)].map((match) => match[1]);
    const packed = readFileSync("linux/package/appimage.sh", "utf8");
    expect(named.length).toBeGreaterThan(8);
    expect(named.filter((name) => !packed.includes(name.replace("*", "")))).toEqual([]);
  });
});

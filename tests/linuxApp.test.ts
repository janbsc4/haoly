import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LINUX_DOWNLOAD_URL } from "../src/lib/linuxMessages";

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

  it("comes with every license that it names", () => {
    const named = [...readFileSync("linux/package/licenses.txt", "utf8").matchAll(/licenses\/([\w.*-]*[\w*])/g)].map((match) => match[1]);
    const packed = readFileSync("linux/package/appimage.sh", "utf8");
    expect(named.length).toBeGreaterThan(8);
    expect(named.filter((name) => !packed.includes(name.replace("*", "")))).toEqual([]);
  });
});

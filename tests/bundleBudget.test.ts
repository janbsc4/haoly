import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach } from "vitest";

import {
  assertFlashcardAppBundleBudget,
  assertStudyEagerBudget,
  assertStudyPageBudget,
  staticImports,
} from "../scripts/validate_bundle_budget.mjs";
import { preloadStudyScripts } from "../scripts/preload_study_scripts.mjs";

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDist() {
  const root = await mkdtemp(join(tmpdir(), "yuwenke-bundle-budget-"));
  tempDirs.push(root);
  const assets = join(root, "_astro");
  await mkdir(assets, { recursive: true });
  return { root, assets };
}

describe("FlashcardApp bundle budget", () => {
  it("accepts one eager app chunk within the gzip ceiling", async () => {
    const { root, assets } = await tempDist();
    await writeFile(join(assets, "FlashcardApp.hash.js"), "export const answer = 42;");

    await expect(assertFlashcardAppBundleBudget(root, 1024)).resolves.toEqual(
      expect.objectContaining({ fileName: "FlashcardApp.hash.js", maximumBytes: 1024 }),
    );
  });

  it("rejects an eager app chunk above the gzip ceiling", async () => {
    const { root, assets } = await tempDist();
    await writeFile(join(assets, "FlashcardApp.hash.js"), "export const answer = 42;");

    await expect(assertFlashcardAppBundleBudget(root, 10)).rejects.toThrow(
      /bytes gzip.*máximo permitido es 10/,
    );
  });

  it("rejects missing or ambiguous eager app chunks", async () => {
    const { root, assets } = await tempDist();
    await expect(assertFlashcardAppBundleBudget(root)).rejects.toThrow(
      /exactamente un chunk eager.*encontrados: 0/,
    );

    await writeFile(join(assets, "FlashcardApp.one.js"), "one");
    await writeFile(join(assets, "FlashcardApp.two.js"), "two");
    await expect(assertFlashcardAppBundleBudget(root)).rejects.toThrow(
      /exactamente un chunk eager.*encontrados: 2/,
    );
  });
});

async function studyRoute(html: string, chunks: Record<string, string>) {
  const { root, assets } = await tempDist();
  await mkdir(join(root, "study", "es"), { recursive: true });
  await writeFile(join(root, "study", "es", "index.html"), html);
  await Promise.all(
    Object.entries(chunks).map(([name, source]) => writeFile(join(assets, name), source)),
  );
  return root;
}

describe("study route eager JavaScript budget", () => {
  it("follows static imports and exports but not lazy import() calls", () => {
    expect(
      staticImports(
        'import{a as b}from"./shared.js";import"./side.js";export{c}from"./re.js";' +
          'const lazy=()=>import("./Conversation.js");',
      ),
    ).toEqual(["shared.js", "side.js", "re.js"]);
  });

  it("counts every chunk the island and page scripts load eagerly, once each", async () => {
    const root = await studyRoute(
      '<astro-island component-url="/_astro/App.js" renderer-url="/_astro/client.js"></astro-island>' +
        '<script type="module" src="/_astro/page.js"></script>',
      {
        "App.js": 'import{x}from"./shared.js";const l=()=>import("./Lazy.js");',
        "client.js": 'import"./shared.js";',
        "page.js": "export const page = 1;",
        "shared.js": "export const x = 1;",
        "Lazy.js": "x".repeat(50_000),
      },
    );

    await expect(assertStudyEagerBudget(root, 1024)).resolves.toEqual(
      expect.objectContaining({ chunkCount: 4, maximumBytes: 1024 }),
    );
  });

  it("names the largest chunks when the eager total exceeds the ceiling", async () => {
    const root = await studyRoute('<astro-island component-url="/_astro/App.js">', {
      "App.js": 'import"./big.js";',
      "big.js": "export const answer = 42;",
    });

    await expect(assertStudyEagerBudget(root, 10)).rejects.toThrow(
      /bytes gzip; el máximo permitido es 10\. Mayores: .*big\.js/,
    );
  });

  it("rejects a study page that loads no app scripts", async () => {
    const root = await studyRoute("<p>Sin scripts</p>", {});

    await expect(assertStudyEagerBudget(root)).rejects.toThrow(/no carga ningún script/);
  });
});

describe("study page", () => {
  const page = '<head></head><astro-island component-url="/_astro/App.js">';
  const chunks = { "App.js": 'import"./shared.js";import("./Lazy.js");', "shared.js": "1", "Lazy.js": "2" };

  it("preloads every script it needs at once, and no lazy one", async () => {
    const root = await studyRoute(page, chunks);
    await expect(assertStudyPageBudget(root)).rejects.toThrow(/no precarga App\.js, shared\.js/);

    await preloadStudyScripts(root, ["study/es/index.html"]);
    await expect(assertStudyPageBudget(root)).resolves.toMatchObject({ route: "study/es/index.html" });
    expect(await readFile(join(root, "study/es/index.html"), "utf8")).not.toContain("Lazy.js");
  });

  it("rejects a page above its gzip ceiling", async () => {
    const root = await studyRoute(page, chunks);
    await expect(assertStudyPageBudget(root, 10)).rejects.toThrow(/bytes gzip; el máximo permitido es 10/);
  });
});

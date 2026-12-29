import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { eagerChunks } from "./validate_bundle_budget.mjs";

export const STUDY_ROUTES = ["study/es/index.html", "study/en/index.html"];

/**
 * Names every script the study page needs in its <head>. Otherwise the browser
 * finds them one import after another, and only once it has read all the cards.
 */
export async function preloadStudyScripts(distDirectory, routes = STUDY_ROUTES) {
  for (const route of routes) {
    const file = resolve(distDirectory, route);
    const links = [...(await eagerChunks(distDirectory, route)).keys()]
      .map((chunk) => `<link rel="modulepreload" href="/_astro/${chunk}">`)
      .join("");
    const html = await readFile(file, "utf8");
    await writeFile(file, html.replace("</head>", () => `${links}</head>`));
  }
}

/** Runs it at the end of every Astro build, which is when the file names are known. */
export const studyScriptPreloads = {
  name: "study-script-preloads",
  hooks: {
    "astro:build:done": ({ dir }) => preloadStudyScripts(fileURLToPath(dir)),
  },
};

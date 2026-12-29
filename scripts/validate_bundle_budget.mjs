import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

export const FLASHCARD_APP_MAX_GZIP_BYTES = 20 * 1024;
// Everything a learner downloads before the first card works: React, the app
// and every module they import statically. Lazy chunks (Léi, Firebase,
// account dialogs) are excluded because they load on demand.
export const STUDY_EAGER_MAX_GZIP_BYTES = 100 * 1024;
export const STUDY_ROUTE = "study/es/index.html";
// The page itself, which is mostly the cards. They grow with every pack, so
// past this it is time to load the packs a learner has not opened separately.
export const STUDY_PAGE_MAX_GZIP_BYTES = 96 * 1024;

export async function assertFlashcardAppBundleBudget(
  distDirectory = resolve("dist"),
  maximumBytes = FLASHCARD_APP_MAX_GZIP_BYTES,
) {
  const assetsDirectory = resolve(distDirectory, "_astro");
  const entries = await readdir(assetsDirectory, { withFileTypes: true });
  const chunks = entries
    .filter((entry) => entry.isFile() && /^FlashcardApp\..+\.js$/.test(entry.name))
    .map((entry) => entry.name);

  if (chunks.length !== 1) {
    throw new Error(
      `Se esperaba exactamente un chunk eager de FlashcardApp; encontrados: ${chunks.length}.`,
    );
  }

  const chunk = await readFile(resolve(assetsDirectory, chunks[0]));
  const gzipBytes = gzipSync(chunk).byteLength;
  if (gzipBytes > maximumBytes) {
    throw new Error(
      `El chunk eager ${chunks[0]} ocupa ${gzipBytes} bytes gzip; ` +
        `el máximo permitido es ${maximumBytes}.`,
    );
  }

  return { fileName: chunks[0], gzipBytes, maximumBytes };
}

// Entry scripts the page itself requests: Astro island components, their
// renderer, and bundled <script> tags.
const PAGE_ENTRY = /(?:component-url|renderer-url|src)="\/_astro\/([^"]+\.js)"/g;
// `import{a}from"./x.js"`, `import"./x.js"` and `export{a}from"./x.js"`, but
// not `import("./x.js")`, which loads lazily.
const STATIC_IMPORT = /\b(?:import|export)\s*(?:[\w$*{}\s,]*?\s*from\s*)?["']\.\/([^"']+\.js)["']/g;

export function staticImports(source) {
  return [...source.matchAll(STATIC_IMPORT)].map((match) => match[1]);
}

export async function eagerChunks(distDirectory, route) {
  const html = await readFile(resolve(distDirectory, route), "utf8");
  const assetsDirectory = resolve(distDirectory, "_astro");
  const pending = [...html.matchAll(PAGE_ENTRY)].map((match) => match[1]);
  const chunks = new Map();
  while (pending.length > 0) {
    const fileName = pending.pop();
    if (chunks.has(fileName)) continue;
    const source = await readFile(resolve(assetsDirectory, fileName));
    chunks.set(fileName, gzipSync(source).byteLength);
    pending.push(...staticImports(source.toString("utf8")));
  }
  return chunks;
}

export async function assertStudyEagerBudget(
  distDirectory = resolve("dist"),
  maximumBytes = STUDY_EAGER_MAX_GZIP_BYTES,
  route = STUDY_ROUTE,
) {
  const chunks = await eagerChunks(distDirectory, route);
  if (chunks.size === 0) {
    throw new Error(`/${route} no carga ningún script de /_astro/; no hay nada que medir.`);
  }
  const gzipBytes = [...chunks.values()].reduce((sum, bytes) => sum + bytes, 0);
  if (gzipBytes > maximumBytes) {
    const largest = [...chunks]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([fileName, bytes]) => `${fileName} (${bytes})`)
      .join(", ");
    throw new Error(
      `El JavaScript eager de /${route} ocupa ${gzipBytes} bytes gzip; ` +
        `el máximo permitido es ${maximumBytes}. Mayores: ${largest}.`,
    );
  }
  return { route, chunkCount: chunks.size, gzipBytes, maximumBytes };
}

export async function assertStudyPageBudget(
  distDirectory = resolve("dist"),
  maximumBytes = STUDY_PAGE_MAX_GZIP_BYTES,
  route = STUDY_ROUTE,
) {
  const html = await readFile(resolve(distDirectory, route), "utf8");
  const gzipBytes = gzipSync(html).byteLength;
  if (gzipBytes > maximumBytes) {
    throw new Error(
      `La página /${route} ocupa ${gzipBytes} bytes gzip; el máximo permitido es ${maximumBytes}.`,
    );
  }
  const missing = [...(await eagerChunks(distDirectory, route)).keys()]
    .filter((chunk) => !html.includes(`<link rel="modulepreload" href="/_astro/${chunk}">`));
  if (missing.length > 0) {
    throw new Error(`/${route} no precarga ${missing.join(", ")}.`);
  }
  return { route, gzipBytes, maximumBytes };
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  const app = await assertFlashcardAppBundleBudget();
  console.log(
    `Presupuesto del chunk eager validado: ${app.gzipBytes}/${app.maximumBytes} bytes gzip.`,
  );
  const study = await assertStudyEagerBudget();
  console.log(
    `Presupuesto del JavaScript eager de /${study.route} validado: ` +
      `${study.gzipBytes}/${study.maximumBytes} bytes gzip en ${study.chunkCount} chunks.`,
  );
  const page = await assertStudyPageBudget();
  console.log(
    `Presupuesto de la página /${page.route} validado: ${page.gzipBytes}/${page.maximumBytes} bytes gzip.`,
  );
}

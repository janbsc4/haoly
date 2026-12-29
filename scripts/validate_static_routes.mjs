import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

import { JSDOM } from "jsdom";

import astroConfig from "../astro.config.mjs";

const APP_SEGMENT = "study";
// The app's old home; its routes must keep forwarding old links and shortcuts.
const LEGACY_APP_SEGMENT = "app";

const expectedMetadata = {
  es: {
    description:
      "Aprende mandarín con cartas y practica tus palabras con Léi, tu compañero de conversación con IA. Con pinyin y explicaciones en español.",
    ogLocale: "es_ES",
  },
  en: {
    description:
      "Learn Mandarin with flashcards and practice your words with Léi, your AI conversation partner. With pinyin and explanations in English.",
    ogLocale: "en_US",
  },
};

function singleElement(document, selector, route) {
  const elements = document.querySelectorAll(selector);
  if (elements.length !== 1) {
    throw new Error(`${route} debe contener exactamente un elemento ${selector}.`);
  }
  return elements[0];
}

function requireAttribute(document, selector, attribute, expected, route) {
  const element = singleElement(document, selector, route);
  const actual = element.getAttribute(attribute);
  if (actual !== expected) {
    throw new Error(`${route} tiene ${selector}[${attribute}] = ${actual}; se esperaba ${expected}.`);
  }
}

function siteAndBase() {
  const site = String(astroConfig.site).replace(/\/$/, "");
  const trimmed = String(astroConfig.base).replace(/^\/+|\/+$/g, "");
  const base = trimmed ? `/${trimmed}/` : "/";
  return { site, base };
}

export function validateLocalizedRouteHtml(html, locale) {
  const { site, base } = siteAndBase();
  const route = `${base}${APP_SEGMENT}/${locale}/`;
  const canonical = `${site}${route}`;
  const metadata = expectedMetadata[locale];
  if (!metadata) throw new Error(`Locale no soportado: ${locale}`);

  const document = new JSDOM(html).window.document;
  if (document.querySelector("[data-home-screen-hint]")) {
    throw new Error(`${route} aún contiene [data-home-screen-hint]; la invitación vive ahora dentro de la app.`);
  }
  if (document.documentElement.lang !== locale) {
    throw new Error(
      `${route} tiene html[lang] = ${document.documentElement.lang}; se esperaba ${locale}.`,
    );
  }
  requireAttribute(document, 'meta[name="description"]', "content", metadata.description, route);
  requireAttribute(document, 'link[rel="canonical"]', "href", canonical, route);
  requireAttribute(
    document,
    'meta[property="og:locale"]',
    "content",
    metadata.ogLocale,
    route,
  );
  requireAttribute(document, 'meta[property="og:url"]', "content", canonical, route);
  requireAttribute(
    document,
    'link[rel="alternate"][hreflang="x-default"]',
    "href",
    `${site}${base}`,
    route,
  );

  const localizedAssets = document.querySelectorAll(
    `[src^="${base}_astro/"], [href^="${base}_astro/"]`,
  );
  if (localizedAssets.length === 0) {
    throw new Error(`${route} no contiene recursos bajo ${base}_astro/.`);
  }

  for (const alternate of Object.keys(expectedMetadata)) {
    requireAttribute(
      document,
      `link[rel="alternate"][hreflang="${alternate}"]`,
      "href",
      `${site}${base}${APP_SEGMENT}/${alternate}/`,
      route,
    );
  }
}

export function resolveEntryFromHtml(html, saved, browserLanguages, {
  standalone = false,
  appleStandalone = false,
  storageBlocked = false,
  search = "",
  hash = "",
} = {}) {
  const script = new JSDOM(html).window.document.querySelector("script")?.textContent;
  if (!script) throw new Error("La ruta de entrada no contiene el resolver de idioma.");

  let lang = "";
  let destination = null;
  runInNewContext(script, {
    navigator: {
      languages: browserLanguages,
      language: browserLanguages[0] ?? "",
      standalone: appleStandalone,
    },
    document: { documentElement: { setAttribute: (_name, value) => { lang = value; } } },
    window: {
      localStorage: { getItem: () => {
        if (storageBlocked) throw new Error("Storage blocked");
        return saved;
      } },
      matchMedia: () => ({ matches: standalone }),
      location: { search, hash, replace: (url) => { destination = url; } },
    },
  });
  return { lang, destination };
}

export function resolveLandingLangFromHtml(html, saved, browserLanguages) {
  return resolveEntryFromHtml(html, saved, browserLanguages).lang;
}

export function validateLandingRouteHtml(html) {
  const { site, base } = siteAndBase();
  const route = base;
  const canonical = `${site}${base}`;

  const document = new JSDOM(html).window.document;
  const hintCount = document.querySelectorAll("[data-home-screen-hint]").length;
  if (hintCount !== 0) {
    throw new Error(`${route} contiene ${hintCount} sugerencias de instalación; se esperaba 0.`);
  }
  const suppressionScript = singleElement(document, "script[data-install-suppression]", route).textContent;
  let suppressed = false;
  runInNewContext(suppressionScript, { window: { addEventListener: (event, callback) => {
    if (event === "beforeinstallprompt") callback({ preventDefault: () => { suppressed = true; } });
  } } });
  if (!suppressed) {
    throw new Error(`${route} bloquea la promoción automática de instalación = false; se esperaba true.`);
  }
  if (!document.documentElement.hasAttribute("data-lang")) {
    throw new Error(`${route} debe exponer html[data-lang] para el interruptor bilingüe.`);
  }
  requireAttribute(document, 'link[rel="canonical"]', "href", canonical, route);

  const appLinks = [...document.querySelectorAll(`a[href^="${base}${APP_SEGMENT}/"]`)]
    .map((anchor) => new URL(anchor.getAttribute("href"), site).pathname);
  for (const locale of Object.keys(expectedMetadata)) {
    if (!appLinks.includes(`${base}${APP_SEGMENT}/${locale}/`)) {
      throw new Error(`${route} debe enlazar a la app en ${locale} (${base}${APP_SEGMENT}/${locale}/).`);
    }
  }
}

/** /es/ and /en/ are the landing in one language, for sharing a link in that language. */
export function validateLocalizedLandingRouteHtml(html, locale) {
  const { site, base } = siteAndBase();
  const route = `${base}${locale}/`;
  const document = new JSDOM(html).window.document;
  if (document.documentElement.lang !== locale) {
    throw new Error(`${route} tiene html[lang] = ${document.documentElement.lang}; se esperaba ${locale}.`);
  }
  requireAttribute(document, 'link[rel="canonical"]', "href", `${site}${route}`, route);
  requireAttribute(document, 'meta[property="og:url"]', "content", `${site}${route}`, route);
  requireAttribute(document, 'link[rel="alternate"][hreflang="x-default"]', "href", `${site}${base}`, route);
  for (const alternate of Object.keys(expectedMetadata)) {
    requireAttribute(document, `link[rel="alternate"][hreflang="${alternate}"]`, "href", `${site}${base}${alternate}/`, route);
  }
  if (document.querySelector('meta[name="robots"][content*="noindex"]')) {
    throw new Error(`${route} no debe llevar noindex: es una página para compartir.`);
  }
  const appLinks = [...document.querySelectorAll(`a[href^="${base}${APP_SEGMENT}/"]`)]
    .map((anchor) => new URL(anchor.getAttribute("href"), site).pathname);
  const expected = `${base}${APP_SEGMENT}/${locale}/`;
  const foreign = appLinks.filter((path) => !path.startsWith(expected));
  if (!appLinks.includes(expected) || foreign.length > 0) {
    throw new Error(`${route} debe enlazar solo a la app en ${locale} (${expected}); enlaza a ${appLinks.join(", ")}.`);
  }
}

/** The privacy policy and the Mac download page are for sharing, so they must be indexable, canonical and bilingual-linked. */
export function validatePrivacyRouteHtml(html, locale, page = "privacy") {
  const { site, base } = siteAndBase();
  const route = `${base}${locale}/${page}/`;
  const document = new JSDOM(html).window.document;
  if (document.documentElement.lang !== locale) {
    throw new Error(`${route} tiene html[lang] = ${document.documentElement.lang}; se esperaba ${locale}.`);
  }
  requireAttribute(document, 'link[rel="canonical"]', "href", `${site}${route}`, route);
  requireAttribute(document, 'link[rel="alternate"][hreflang="x-default"]', "href", `${site}${base}`, route);
  for (const alternate of Object.keys(expectedMetadata)) {
    requireAttribute(document, `link[rel="alternate"][hreflang="${alternate}"]`, "href", `${site}${base}${alternate}/${page}/`, route);
  }
  singleElement(document, "h1", route);
  if (document.querySelector('meta[name="robots"][content*="noindex"]')) {
    throw new Error(`${route} no debe llevar noindex.`);
  }
  if (/@[\w-]+\.[a-z]{2,}/i.test(document.body.textContent ?? "")) {
    throw new Error(`${route} no debe mostrar direcciones de correo personales.`);
  }
}

export function validateAppEntryRouteHtml(html, segment = APP_SEGMENT) {
  const { site, base } = siteAndBase();
  const route = `${base}${segment}/`;
  const document = new JSDOM(html).window.document;
  singleElement(document, "script[data-app-launch]", route);
  requireAttribute(document, 'link[rel="manifest"]', "href", `${base}site.webmanifest`, route);
  for (const locale of Object.keys(expectedMetadata)) {
    const link = document.querySelector(`a[lang="${locale}"]`);
    const actual = link && new URL(link.getAttribute("href"), site).pathname;
    const expected = `${base}${APP_SEGMENT}/${locale}/`;
    if (actual !== expected) {
      throw new Error(`${route} tiene enlace de idioma ${locale} = ${actual}; se esperaba ${expected}.`);
    }
  }
}

export function resolveLegacyRedirectFromHtml(html, { search = "", hash = "" } = {}) {
  const script = new JSDOM(html).window.document.querySelector("script[data-legacy-redirect]")?.textContent;
  if (!script) throw new Error("La ruta antigua no contiene el script de redirección.");
  let destination = null;
  runInNewContext(script, {
    window: { location: { search, hash, replace: (url) => { destination = url; } } },
  });
  return destination;
}

export function validateLegacyLocaleRouteHtml(html, locale) {
  const { site, base } = siteAndBase();
  const route = `${base}${LEGACY_APP_SEGMENT}/${locale}/`;
  const target = `${base}${APP_SEGMENT}/${locale}/`;
  const document = new JSDOM(html).window.document;
  requireAttribute(document, 'meta[name="robots"]', "content", "noindex", route);
  requireAttribute(document, 'link[rel="canonical"]', "href", `${site}${target}`, route);
  requireAttribute(document, 'meta[http-equiv="refresh"]', "content", `0; url=${target}`, route);
  const search = "?source=homescreen";
  const hash = "#conversation";
  const expected = `${target}${search}${hash}`;
  const actual = resolveLegacyRedirectFromHtml(html, { search, hash });
  if (actual !== expected) {
    throw new Error(`${route} redirige a ${actual}; se esperaba ${expected}.`);
  }
}

const SHAREABLE_PAGES = [
  "index.html",
  ...Object.keys(expectedMetadata).flatMap((locale) => [
    `${locale}/index.html`,
    `${APP_SEGMENT}/${locale}/index.html`,
  ]),
];

/** Link previews break silently when a page names a social image that was never deployed. */
export async function assertSocialImagesDeployed(distDirectory = resolve("dist")) {
  const { site, base } = siteAndBase();
  const deployedPrefix = `${site}${base}`;
  for (const page of SHAREABLE_PAGES) {
    const document = new JSDOM(await readFile(resolve(distDirectory, page), "utf8")).window.document;
    const images = [
      ...document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]'),
    ].map((meta) => meta.getAttribute("content") ?? "");
    if (images.length === 0) throw new Error(`${page} no declara og:image.`);
    for (const image of images) {
      const file = image.startsWith(deployedPrefix) ? image.slice(deployedPrefix.length) : null;
      if (!file || !existsSync(resolve(distDirectory, file))) {
        throw new Error(`${page} enlaza la imagen social ${image}, que no está en ${distDirectory}.`);
      }
    }
  }
}

export async function assertAuditsNotDeployed(
  distDirectory = resolve("dist"),
  publicDirectory = resolve("public"),
) {
  if (existsSync(resolve(publicDirectory, "audits"))) {
    throw new Error(
      "public/audits no debe existir: las auditorías se guardan en audits/ y no se despliegan.",
    );
  }
  const entries = await readdir(distDirectory, { recursive: true });
  const leaked = entries.filter((entry) => entry.split(/[\\/]/).includes("audits"));
  if (leaked.length > 0) {
    throw new Error(
      `dist contiene rutas de auditoría que no deben desplegarse: ${leaked.join(", ")}`,
    );
  }
}

/** The study page holds one language; switching fetches the other from here, so a missing text would block it. */
export async function assertCardTextsDeployed(distDirectory = resolve("dist")) {
  for (const locale of Object.keys(expectedMetadata)) {
    const route = `${APP_SEGMENT}/${locale}`;
    const html = await readFile(resolve(distDirectory, route, "index.html"), "utf8");
    const ids = new Set(html.match(/\bFC\d{3}\b/g));
    const file = `${route}/cards.json`;
    const texts = JSON.parse(await readFile(resolve(distDirectory, file), "utf8"));
    const missing = [...ids].filter((id) => !texts[id]?.[0]);
    if (ids.size === 0 || missing.length > 0) {
      throw new Error(`${file} no tiene los textos de ${missing.join(", ") || "ninguna tarjeta"}.`);
    }
  }
}

/**
 * The install invitation depends on two deployed facts: the study page captures `beforeinstallprompt`
 * from a script that shares its module with the app (so the early event is not lost), and the
 * reminders service worker sits at the root with no fetch handler (so it can never affect loading).
 */
export async function assertInstallAndServiceWorkerDeployed(distDirectory = resolve("dist")) {
  const worker = await readFile(resolve(distDirectory, "sw.js"), "utf8").catch(() => {
    throw new Error("dist/sw.js debe existir en la raíz del sitio para que su alcance cubra toda la app.");
  });
  if (/addEventListener\(\s*["']fetch["']|\.onfetch\b|\bcaches\b/.test(worker)) {
    throw new Error("sw.js no debe interceptar peticiones ni usar cachés: solo gestiona push y clics en avisos.");
  }

  const assets = resolve(distDirectory, "_astro");
  const appChunk = (await readdir(assets)).find((name) => /^FlashcardApp\..+\.js$/.test(name));
  const appImports = appChunk ? await readFile(resolve(assets, appChunk), "utf8") : "";
  for (const locale of Object.keys(expectedMetadata)) {
    const route = `${APP_SEGMENT}/${locale}/`;
    const document = new JSDOM(await readFile(resolve(distDirectory, route, "index.html"), "utf8")).window.document;
    const sources = [...document.querySelectorAll("script[type=module][src]")].map((script) => script.getAttribute("src"));
    let sharesModule = false;
    for (const source of sources) {
      const code = await readFile(resolve(distDirectory, source.replace(/^\//, "")), "utf8");
      const shared = [...code.matchAll(/from"\.\/(homeScreen\.[^"]+\.js)"/g)].map((match) => match[1]);
      sharesModule ||= shared.some((chunk) => appImports.includes(chunk));
    }
    if (!sharesModule) {
      throw new Error(`${route} debe capturar beforeinstallprompt con un script que comparta el módulo homeScreen con la app.`);
    }
  }
}

/**
 * Installed apps reload when `version.json` names a build other than the one stamped on the study
 * page they are running (src/lib/appUpdate.ts). Both must exist and agree in the same build, or every
 * installed app would reload on every return, or never.
 */
export async function assertBuildStampDeployed(distDirectory = resolve("dist")) {
  const raw = await readFile(resolve(distDirectory, "version.json"), "utf8").catch(() => {
    throw new Error("dist/version.json debe existir para que las apps instaladas detecten versiones nuevas.");
  });
  let published;
  try {
    published = JSON.parse(raw).build;
  } catch {
    published = undefined;
  }
  if (typeof published !== "string" || !published) {
    throw new Error(`dist/version.json debe ser {"build": "<id>"}; contiene ${raw}`);
  }
  for (const locale of Object.keys(expectedMetadata)) {
    const route = `${APP_SEGMENT}/${locale}/`;
    const document = new JSDOM(await readFile(resolve(distDirectory, route, "index.html"), "utf8")).window.document;
    const stamped = singleElement(document, 'meta[name="haoly-build"]', route).getAttribute("content");
    if (stamped !== published) {
      throw new Error(`${route} lleva la versión ${stamped}; version.json publica ${published}.`);
    }
  }
}

export async function validateStaticRoutes(distDirectory = resolve("dist")) {
  await Promise.all(
    Object.keys(expectedMetadata).map(async (locale) => {
      const html = await readFile(resolve(distDirectory, APP_SEGMENT, locale, "index.html"), "utf8");
      validateLocalizedRouteHtml(html, locale);
    }),
  );

  const rootHtml = await readFile(resolve(distDirectory, "index.html"), "utf8");
  validateLandingRouteHtml(rootHtml);
  await Promise.all(
    Object.keys(expectedMetadata).map(async (locale) => {
      const html = await readFile(resolve(distDirectory, locale, "index.html"), "utf8");
      validateLocalizedLandingRouteHtml(html, locale);
    }),
  );
  await Promise.all(
    Object.keys(expectedMetadata).map(async (locale) => {
      for (const page of ["privacy", "mac"]) {
        const html = await readFile(resolve(distDirectory, locale, page, "index.html"), "utf8");
        validatePrivacyRouteHtml(html, locale, page);
      }
    }),
  );
  const appEntryHtml = await readFile(resolve(distDirectory, APP_SEGMENT, "index.html"), "utf8");
  validateAppEntryRouteHtml(appEntryHtml);
  const legacyEntryHtml = await readFile(
    resolve(distDirectory, LEGACY_APP_SEGMENT, "index.html"),
    "utf8",
  );
  validateAppEntryRouteHtml(legacyEntryHtml, LEGACY_APP_SEGMENT);
  await Promise.all(
    Object.keys(expectedMetadata).map(async (locale) => {
      const html = await readFile(
        resolve(distDirectory, LEGACY_APP_SEGMENT, locale, "index.html"),
        "utf8",
      );
      validateLegacyLocaleRouteHtml(html, locale);
    }),
  );

  const rootCases = [
    ["es", ["en-US"], "es"],
    ["en", ["es-ES"], "en"],
    [null, ["es-ES", "en-US"], "es"],
    [null, ["en-US"], "en"],
    [null, ["fr-FR", "es-ES"], "es"],
    [null, ["fr-FR"], "en"],
    ["fr", ["es-ES"], "es"],
  ];
  for (const [saved, languages, expected] of rootCases) {
    const actual = resolveLandingLangFromHtml(rootHtml, saved, languages);
    if (actual !== expected) {
      throw new Error(`La raíz resolvió el idioma ${actual}; se esperaba ${expected}.`);
    }
    const expectedUrl = `${siteAndBase().base}${APP_SEGMENT}/${expected}/`;
    for (const [html, options, destination] of [
      [rootHtml, {}, null],
      [rootHtml, { standalone: true }, expectedUrl],
      [rootHtml, { appleStandalone: true }, expectedUrl],
      [appEntryHtml, {}, expectedUrl],
      [legacyEntryHtml, {}, expectedUrl],
    ]) {
      const actualUrl = resolveEntryFromHtml(html, saved, languages, options).destination;
      if (actualUrl !== destination) {
        throw new Error(`La entrada abrió ${actualUrl}; se esperaba ${destination}.`);
      }
    }
  }

  await assertSocialImagesDeployed(distDirectory);
  await assertAuditsNotDeployed(distDirectory);
  await assertCardTextsDeployed();
  await assertInstallAndServiceWorkerDeployed(distDirectory);
  await assertBuildStampDeployed(distDirectory);
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  await validateStaticRoutes();
  console.log("Rutas estáticas validadas: landing raíz, landings /es/ y /en/, entrada de app, app localizada y redirecciones desde /app/.");
}

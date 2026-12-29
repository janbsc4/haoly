import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { afterEach } from "vitest";

import {
  appLaunchResolverScript,
  landingLangResolverScript,
  legacyLocaleRedirectScript,
} from "../src/lib/locale";
import {
  assertAuditsNotDeployed,
  assertCardTextsDeployed,
  assertBuildStampDeployed,
  assertInstallAndServiceWorkerDeployed,
  assertSocialImagesDeployed,
  resolveEntryFromHtml,
  resolveLandingLangFromHtml,
  resolveLegacyRedirectFromHtml,
  validateLocalizedRouteHtml,
  validateLandingRouteHtml,
  validateLocalizedLandingRouteHtml,
  validateAppEntryRouteHtml,
  validatePrivacyRouteHtml,
  validateLegacyLocaleRouteHtml,
} from "../scripts/validate_static_routes.mjs";

const site = "https://haoly.app";
const base = "/";

function routeHtml(locale: "es" | "en") {
  const metadata =
    locale === "es"
      ? {
          description:
            "Aprende mandarín con cartas y practica tus palabras con Léi, tu compañero de conversación con IA. Con pinyin y explicaciones en español.",
          ogLocale: "es_ES",
        }
      : {
          description:
            "Learn Mandarin with flashcards and practice your words with Léi, your AI conversation partner. With pinyin and explanations in English.",
          ogLocale: "en_US",
        };
  const canonical = `${site}${base}study/${locale}/`;

  return `<!doctype html>
<html lang="${locale}">
<head>
<meta name="description" content="${metadata.description}">
<link rel="canonical" href="${canonical}">
<link rel="alternate" hreflang="es" href="${site}${base}study/es/">
<link rel="alternate" hreflang="en" href="${site}${base}study/en/">
<link rel="alternate" hreflang="x-default" href="${site}${base}">
<meta property="og:locale" content="${metadata.ogLocale}">
<meta property="og:url" content="${canonical}">
<script src="${base}_astro/app.js"></script>
</head>
<body></body>
</html>`;
}

describe("localized static route validation", () => {
  it.each(["es", "en"] as const)("accepts complete %s metadata", (locale) => {
    expect(() => validateLocalizedRouteHtml(routeHtml(locale), locale)).not.toThrow();
  });

  it("rejects metadata that points at the wrong locale", () => {
    expect(() =>
      validateLocalizedRouteHtml(
        routeHtml("en").replace("/study/en/", "/study/es/"),
        "en",
      ),
    ).toThrow("/study/en/");
  });

  it("ignores expected metadata hidden in comments", () => {
    const html = routeHtml("en").replace(
      '<link rel="canonical" href="https://haoly.app/study/en/">',
      '<!-- <link rel="canonical" href="https://haoly.app/study/en/"> -->',
    );
    expect(() => validateLocalizedRouteHtml(html, "en")).toThrow(
      "exactamente un elemento",
    );
  });

  it("rejects conflicting duplicate metadata", () => {
    const html = routeHtml("en").replace(
      '<link rel="canonical" href="https://haoly.app/study/en/">',
      '<link rel="canonical" href="https://haoly.app/study/en/">' +
        '<link rel="canonical" href="https://example.com/wrong/">',
    );
    expect(() => validateLocalizedRouteHtml(html, "en")).toThrow(
      "exactamente un elemento",
    );
  });

  it("rejects the old install banner outside the app's own prompt", () => {
    const html = routeHtml("en").replace("<body></body>", "<body><aside data-home-screen-hint hidden></aside></body>");
    expect(() => validateLocalizedRouteHtml(html, "en")).toThrow("[data-home-screen-hint]");
  });
});

describe("landing root validation", () => {
  function landingHtml() {
    return `<!doctype html>
<html lang="es" data-lang="es">
<head>
<link rel="canonical" href="${site}${base}">
<script data-install-suppression>window.addEventListener("beforeinstallprompt", (event) => event.preventDefault());</script>
</head>
<body>
<a href="${base}study/es/">Abrir</a>
<a href="${base}study/en/">Open</a>
</body>
</html>`;
  }

  it("accepts a landing page that links both app locales", () => {
    expect(() => validateLandingRouteHtml(landingHtml())).not.toThrow();
  });

  it("rejects an installation banner on the landing page", () => {
    const html = landingHtml().replace("</body>", '<aside data-home-screen-hint></aside></body>');
    expect(() => validateLandingRouteHtml(html)).toThrow("se esperaba 0");
  });

  it("requires the landing page to suppress Chrome's automatic install promotion", () => {
    const html = landingHtml().replace("event.preventDefault()", "event");
    expect(() => validateLandingRouteHtml(html)).toThrow("se esperaba true");
  });

  it("rejects a landing page missing the bilingual data-lang flag", () => {
    const html = landingHtml().replace(' data-lang="es"', "");
    expect(() => validateLandingRouteHtml(html)).toThrow("data-lang");
  });

  it("rejects a landing page that forgets one app locale", () => {
    const html = landingHtml().replace(
      `<a href="${base}study/en/">Open</a>`,
      "",
    );
    expect(() => validateLandingRouteHtml(html)).toThrow(`${base}study/en/`);
  });

  it.each([
    ["es", ["en-US"], "es"],
    ["en", ["es-ES"], "en"],
    [null, ["es-ES", "en-US"], "es"],
    [null, ["en-US"], "en"],
    [null, ["fr-FR", "es-ES"], "es"],
    [null, ["fr-FR"], "en"],
    ["fr", ["es-ES"], "es"],
  ] as const)("resolves the landing language (%s, %j) to %s", (saved, languages, expected) => {
    const html = `<html><head><script>${landingLangResolverScript()}</script></head></html>`;
    expect(resolveLandingLangFromHtml(html, saved, [...languages])).toBe(expected);
    const attributes: Record<string, string> = {};
    runInNewContext(landingLangResolverScript(), {
      navigator: { languages },
      window: { localStorage: { getItem: () => saved } },
      document: { documentElement: {
        setAttribute: (name: string, value: string) => { attributes[name] = value; },
      } },
    });
    expect(attributes).toEqual({ "data-lang": expected, lang: expected });
  });
});

describe("single-language landing validation", () => {
  function sharedLandingHtml(locale: "es" | "en") {
    return `<!doctype html>
<html lang="${locale}" data-lang="${locale}">
<head>
<link rel="canonical" href="${site}${base}${locale}/">
<meta property="og:url" content="${site}${base}${locale}/">
<link rel="alternate" hreflang="es" href="${site}${base}es/">
<link rel="alternate" hreflang="en" href="${site}${base}en/">
<link rel="alternate" hreflang="x-default" href="${site}${base}">
</head>
<body><a href="${base}study/${locale}/">Open</a><a href="${base}study/${locale}/#conversation">Chat</a></body>
</html>`;
  }

  it.each(["es", "en"] as const)("accepts a shareable %s landing that stays in its language", (locale) => {
    expect(() => validateLocalizedLandingRouteHtml(sharedLandingHtml(locale), locale)).not.toThrow();
  });

  it("rejects a shareable landing that links the app in the other language", () => {
    const html = sharedLandingHtml("en").replace("</body>", `<a href="${base}study/es/">Abrir</a></body>`);
    expect(() => validateLocalizedLandingRouteHtml(html, "en")).toThrow("solo a la app en en");
  });

  it("rejects a shareable landing hidden from search engines", () => {
    const html = sharedLandingHtml("es").replace("</head>", '<meta name="robots" content="noindex"></head>');
    expect(() => validateLocalizedLandingRouteHtml(html, "es")).toThrow("noindex");
  });

  it("rejects a shareable landing whose canonical points at the homepage", () => {
    const html = sharedLandingHtml("es").replace(`href="${site}${base}es/">\n<meta`, `href="${site}${base}">\n<meta`);
    expect(() => validateLocalizedLandingRouteHtml(html, "es")).toThrow("canonical");
  });
});

describe("Home Screen app entry", () => {
  const rootHtml = `<script>${landingLangResolverScript()}</script>`;
  const appHtml = `<script data-app-launch>${appLaunchResolverScript()}</script>`;

  it("keeps ordinary browser visits on the landing page", () => {
    expect(resolveEntryFromHtml(rootHtml, "es", ["en-US"]).destination).toBeNull();
  });

  it.each([
    { standalone: true },
    { appleStandalone: true },
  ])("sends an existing installed root shortcut to the saved language (%j)", (options) => {
    expect(resolveEntryFromHtml(rootHtml, "es", ["en-US"], options).destination).toBe("/study/es/");
  });

  it("launches the app in the saved language while keeping conversation links", () => {
    expect(resolveEntryFromHtml(appHtml, "en", ["es-ES"], {
      search: "?source=homescreen", hash: "#conversation",
    }).destination).toBe("/study/en/?source=homescreen#conversation");
  });

  it("uses browser language when storage is blocked", () => {
    expect(resolveEntryFromHtml(appHtml, "en", ["es-ES"], {
      storageBlocked: true,
    }).destination).toBe("/study/es/");
  });

  it("falls back to English when neither language preference is supported", () => {
    expect(resolveEntryFromHtml(appHtml, "fr", ["de-DE"]).destination).toBe("/study/en/");
  });

  it("requires the app entry to link its manifest and both language fallbacks", () => {
    const html = `${appHtml}
      <link rel="manifest" href="${base}site.webmanifest">
      <a lang="es" href="${base}study/es/">Abrir</a>
      <a lang="en" href="${base}study/en/">Open</a>`;
    expect(() => validateAppEntryRouteHtml(html)).not.toThrow();
    expect(() => validateAppEntryRouteHtml(html.replace(`${base}study/en/`, "/wrong/")))
      .toThrow("se esperaba /study/en/");
  });
});

describe("legacy /app/ routes", () => {
  function legacyHtml(locale: "es" | "en") {
    return `<meta name="robots" content="noindex">
<script data-legacy-redirect>${legacyLocaleRedirectScript(locale)}</script>
<meta http-equiv="refresh" content="0; url=${base}study/${locale}/">
<link rel="canonical" href="${site}${base}study/${locale}/">`;
  }

  it("forwards an old shared link to the study path, keeping query and hash", () => {
    expect(resolveLegacyRedirectFromHtml(legacyHtml("es"), {
      search: "?source=share", hash: "#conversation",
    })).toBe("/study/es/?source=share#conversation");
  });

  it.each(["es", "en"] as const)("accepts a complete %s legacy redirect", (locale) => {
    expect(() => validateLegacyLocaleRouteHtml(legacyHtml(locale), locale)).not.toThrow();
  });

  it("rejects a legacy redirect that sends readers to the wrong locale", () => {
    const html = legacyHtml("en").replace(legacyLocaleRedirectScript("en"), legacyLocaleRedirectScript("es"));
    expect(() => validateLegacyLocaleRouteHtml(html, "en"))
      .toThrow("se esperaba /study/en/?source=homescreen#conversation");
  });

  it("rejects a legacy redirect that search engines could index", () => {
    const html = legacyHtml("es").replace('<meta name="robots" content="noindex">', "");
    expect(() => validateLegacyLocaleRouteHtml(html, "es")).toThrow('meta[name="robots"]');
  });

  it("keeps old Home Screen shortcuts at /app/ launching the study path", () => {
    const html = `<script data-app-launch>${appLaunchResolverScript()}</script>
      <link rel="manifest" href="${base}site.webmanifest">
      <a lang="es" href="${base}study/es/">Abrir</a>
      <a lang="en" href="${base}study/en/">Open</a>`;
    expect(() => validateAppEntryRouteHtml(html, "app")).not.toThrow();
    expect(resolveEntryFromHtml(html, "es", ["en-US"]).destination).toBe("/study/es/");
  });
});

describe("the cards in the other language", () => {
  it("must have a text for every card on the page", async () => {
    const dist = await mkdtemp(join(tmpdir(), "yuwenke-card-texts-"));
    try {
      for (const locale of ["es", "en"]) {
        await mkdir(join(dist, "study", locale), { recursive: true });
        await writeFile(join(dist, "study", locale, "index.html"), "&quot;FC001&quot; &quot;FC002&quot;");
        await writeFile(join(dist, "study", locale, "cards.json"), JSON.stringify({ FC001: ["a"], FC002: ["b"] }));
      }
      await expect(assertCardTextsDeployed(dist)).resolves.toBeUndefined();
      await writeFile(join(dist, "study", "en", "cards.json"), JSON.stringify({ FC001: ["a"] }));
      await expect(assertCardTextsDeployed(dist)).rejects.toThrow("study/en/cards.json no tiene los textos de FC002.");
    } finally {
      await rm(dist, { recursive: true, force: true });
    }
  });
});

describe("audits deployment guard", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function tempProject() {
    const root = await mkdtemp(join(tmpdir(), "yuwenke-audits-"));
    tempDirs.push(root);
    const dist = join(root, "dist");
    const publicDirectory = join(root, "public");
    await mkdir(dist, { recursive: true });
    await mkdir(publicDirectory, { recursive: true });
    return { dist, publicDirectory };
  }

  it("accepts a build output without audit files", async () => {
    const { dist, publicDirectory } = await tempProject();
    await writeFile(join(dist, "index.html"), "<html></html>");
    await expect(assertAuditsNotDeployed(dist, publicDirectory)).resolves.toBeUndefined();
  });

  it("rejects a build output that copied the audits folder", async () => {
    const { dist, publicDirectory } = await tempProject();
    await mkdir(join(dist, "audits"), { recursive: true });
    await writeFile(join(dist, "audits", "report.md"), "# report");
    await expect(assertAuditsNotDeployed(dist, publicDirectory)).rejects.toThrow(
      /audits/,
    );
  });

  it("rejects a nested audits path anywhere in the build output", async () => {
    const { dist, publicDirectory } = await tempProject();
    await mkdir(join(dist, "assets", "audits"), { recursive: true });
    await writeFile(join(dist, "assets", "audits", "report.md"), "# report");
    await expect(assertAuditsNotDeployed(dist, publicDirectory)).rejects.toThrow(
      /audits/,
    );
  });

  it("rejects moving audits into the deployable public folder", async () => {
    const { dist, publicDirectory } = await tempProject();
    await mkdir(join(publicDirectory, "audits"), { recursive: true });
    await expect(assertAuditsNotDeployed(dist, publicDirectory)).rejects.toThrow(
      /public\/audits/,
    );
  });
});

describe("social preview deployment guard", () => {
  const shareablePages = ["index.html", "es/index.html", "en/index.html", "study/es/index.html", "study/en/index.html"];
  let dist = "";

  afterEach(async () => {
    await rm(dist, { recursive: true, force: true });
  });

  async function buildOutput(imageUrl: string, deployedFiles: string[]) {
    dist = await mkdtemp(join(tmpdir(), "haoly-social-"));
    for (const page of shareablePages) {
      await mkdir(join(dist, page, ".."), { recursive: true });
      await writeFile(
        join(dist, page),
        `<html><head><meta property="og:image" content="${imageUrl}"><meta name="twitter:image" content="${imageUrl}"></head></html>`,
      );
    }
    for (const file of deployedFiles) await writeFile(join(dist, file), "");
    return dist;
  }

  it("accepts pages whose preview image is deployed with the site", async () => {
    await expect(
      assertSocialImagesDeployed(await buildOutput(`${site}${base}og.jpg`, ["og.jpg"])),
    ).resolves.toBeUndefined();
  });

  it("rejects pages that still name a preview image the build no longer ships", async () => {
    await expect(
      assertSocialImagesDeployed(await buildOutput(`${site}${base}og.png`, ["og.jpg"])),
    ).rejects.toThrow("index.html enlaza la imagen social https://haoly.app/og.png");
  });

  it("rejects a preview image hosted outside the site", async () => {
    await expect(
      assertSocialImagesDeployed(await buildOutput("https://example.com/og.jpg", ["og.jpg"])),
    ).rejects.toThrow("https://example.com/og.jpg");
  });
});

describe("privacy policy route validation", () => {
  const privacyHtml = (locale: "es" | "en", body = "<h1>Privacy</h1>") => `<!doctype html>
<html lang="${locale}"><head>
<link rel="canonical" href="${site}${base}${locale}/privacy/">
<link rel="alternate" hreflang="es" href="${site}${base}es/privacy/">
<link rel="alternate" hreflang="en" href="${site}${base}en/privacy/">
<link rel="alternate" hreflang="x-default" href="${site}${base}">
</head><body>${body}</body></html>`;

  it.each(["es", "en"] as const)("accepts a canonical, cross-linked %s page", (locale) => {
    expect(() => validatePrivacyRouteHtml(privacyHtml(locale), locale)).not.toThrow();
  });

  it("rejects a page whose canonical points at the other language", () => {
    expect(() => validatePrivacyRouteHtml(privacyHtml("en"), "es")).toThrow("html[lang]");
  });

  it("rejects personal email addresses in the policy", () => {
    const html = privacyHtml("en", "<h1>Privacy</h1><p>Write to jan@example.com</p>");
    expect(() => validatePrivacyRouteHtml(html, "en")).toThrow("correo");
  });
});

describe("install invitation and service worker deployment guard", () => {
  let dist = "";

  afterEach(async () => {
    await rm(dist, { recursive: true, force: true });
  });

  async function buildOutput({ worker = "self.addEventListener('push', () => {});", captureImports = "homeScreen.abc.js" } = {}) {
    dist = await mkdtemp(join(tmpdir(), "haoly-install-"));
    await mkdir(join(dist, "_astro"), { recursive: true });
    if (worker !== null) await writeFile(join(dist, "sw.js"), worker);
    await writeFile(join(dist, "_astro", "FlashcardApp.xyz.js"), 'import{n}from"./homeScreen.abc.js";');
    await writeFile(join(dist, "_astro", "capture.js"), `import{n as e}from"./${captureImports}";e();`);
    for (const locale of ["es", "en"]) {
      await mkdir(join(dist, "study", locale), { recursive: true });
      await writeFile(
        join(dist, "study", locale, "index.html"),
        '<html><body><script type="module" src="/_astro/capture.js"></script></body></html>',
      );
    }
    return dist;
  }

  it("accepts a push-only worker at the root and a capture script sharing the app's module", async () => {
    await expect(assertInstallAndServiceWorkerDeployed(await buildOutput())).resolves.toBeUndefined();
  });

  it("rejects a worker that intercepts fetches", async () => {
    await expect(
      assertInstallAndServiceWorkerDeployed(await buildOutput({ worker: "self.addEventListener('fetch', () => {});" })),
    ).rejects.toThrow("sw.js no debe interceptar");
  });

  it("rejects a worker that is missing from the site root", async () => {
    dist = await buildOutput();
    await rm(join(dist, "sw.js"));
    await expect(assertInstallAndServiceWorkerDeployed(dist)).rejects.toThrow("dist/sw.js debe existir");
  });

  it("rejects a capture script with its own copy of the install module", async () => {
    await expect(
      assertInstallAndServiceWorkerDeployed(await buildOutput({ captureImports: "other.js" })),
    ).rejects.toThrow("comparta el módulo homeScreen");
  });
});

describe("build stamp deployment guard", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  async function distWith(version: string | null, stamps: Record<"es" | "en", string>) {
    const dist = await mkdtemp(join(tmpdir(), "haoly-build-stamp-"));
    tempDirs.push(dist);
    if (version !== null) await writeFile(join(dist, "version.json"), version);
    for (const [locale, build] of Object.entries(stamps)) {
      await mkdir(join(dist, "study", locale), { recursive: true });
      await writeFile(join(dist, "study", locale, "index.html"), `<html><head><meta name="haoly-build" content="${build}"></head></html>`);
    }
    return dist;
  }

  it("accepts study pages stamped with the build that version.json publishes", async () => {
    const dist = await distWith('{"build":"abc123"}', { es: "abc123", en: "abc123" });
    await expect(assertBuildStampDeployed(dist)).resolves.toBeUndefined();
  });

  it("rejects a build without version.json", async () => {
    const dist = await distWith(null, { es: "abc123", en: "abc123" });
    await expect(assertBuildStampDeployed(dist)).rejects.toThrow(/version\.json debe existir/);
  });

  it("rejects a version.json without a build id", async () => {
    const dist = await distWith('{"version":1}', { es: "abc123", en: "abc123" });
    await expect(assertBuildStampDeployed(dist)).rejects.toThrow(/\{"build": "<id>"\}/);
  });

  it("rejects a study page stamped with another build", async () => {
    const dist = await distWith('{"build":"abc123"}', { es: "abc123", en: "old999" });
    await expect(assertBuildStampDeployed(dist)).rejects.toThrow("study/en/ lleva la versión old999; version.json publica abc123.");
  });
});

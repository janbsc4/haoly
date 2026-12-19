import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readSource = (path: string) => readFileSync(path, "utf8");
const brand = readSource("src/styles/brand.css");
const app = readSource("src/styles/global.css");
const landing = readSource("src/styles/landing.css");

function declarations(css: string, selector: string): string {
  return css.match(new RegExp(`(?:^|\\n)\\.${selector}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
}

function luminance(token: string): number {
  const hex = brand.match(new RegExp(`${token}: #([a-f0-9]{6});`))?.[1];
  expect(hex, `${token} must have an explicit color`).toBeDefined();
  const channels = [0, 2, 4].map((offset) => {
    const value = Number.parseInt(hex!.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(foreground: string, background: string): number {
  const [a, b] = [luminance(foreground), luminance(background)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

describe("shared visual identity", () => {
  it.each([
    ["study app", app],
    ["landing page", landing],
  ])("loads the shared fonts and palette in the %s without redefining them", (_name, css) => {
    expect(css.trimStart()).toMatch(/^@import "\.\/brand\.css";/);
    expect(css).not.toContain("@font-face");
    const tokens = [...brand.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]);
    expect(tokens).toContain("--font-ui");
    expect(tokens).toContain("--primary");
    for (const token of tokens) {
      expect(css, `${token} must be defined only in brand.css`).not.toMatch(new RegExp(`${token}\\s*:`));
    }
  });

  it("clips landing overflow inside main so phones cannot pan the page sideways", () => {
    expect(landing).toMatch(/(?:^|\n)main\s*\{[^}]*overflow-x: clip/);
    expect(landing.match(/(?:^|\n)body\s*\{([^}]+)\}/)?.[1]).not.toContain("overflow");
  });

  it("uses the app UI font for landing headings without loading a second Latin font", () => {
    const headings = landing.match(/h1, h2\s*\{([^}]+)\}/)?.[1];
    expect(headings).toContain("font-family: var(--font-ui)");
    expect(headings).toContain("font-weight: 700");
    expect(landing).not.toContain("--font-display");
    expect(readSource("src/components/NoBsLanding.astro")).not.toMatch(/Young Serif|young-serif/);
  });

  it("gives the sample card's reveal button the app's primary button colors, including hover", () => {
    for (const [appSelector, landingSelector, token] of [
      ["button-primary", "lp-demo-reveal", "--primary"],
      ["button-primary:hover", "lp-demo-reveal:hover", "--primary-dark"],
    ]) {
      const background = `background: var(${token})`;
      expect(declarations(app, appSelector)).toContain(background);
      expect(declarations(landing, landingSelector)).toContain(background);
    }
  });

  it("removes marketing eyebrows while keeping the sample card's actual prompt label", () => {
    const page = readSource("src/components/NoBsLanding.astro");
    expect(page).not.toContain("lp-eyebrow");
    expect(landing).not.toContain("lp-eyebrow");
    expect(page).toMatch(/class="lp-demo-label"><T .*?messages\[l\]\.card\.promptEyebrow/);
  });

  it("shares a visible raspberry keyboard ring across interactive controls", () => {
    expect(brand).toContain("--focus: var(--primary)");
    const rule = brand.match(/:where\(([^)]+)\):focus-visible\s*\{([^}]+)\}/);
    for (const control of ["button", "a", "input", "select", "textarea", "summary", "[tabindex]"]) {
      expect(rule?.[1].split(", ")).toContain(control);
    }
    expect(rule?.[2]).toContain("outline: 2px solid var(--focus)");
    expect(rule?.[2]).toContain("outline-offset: 3px");
    expect(brand).not.toContain("outline: none");
    expect(landing).toContain(".lp-chat-answer summary:focus-visible { outline-color: var(--surface)");
    expect(readSource("src/styles/conversation.css")).toContain(".chat-learner summary:focus-visible");
    expect(app).toMatch(/\.card-prompt h2\[tabindex="-1"\]:focus,\s*\.card-answer\[tabindex="-1"\]:focus\s*\{\s*outline: none;/);
  });

  it("keeps the focus ring above 3:1 contrast on the app's light surfaces", () => {
    for (const token of ["--paper", "--surface", "--surface-warm", "--primary-soft"]) {
      expect(contrast("--primary", token), `focus ring contrast against ${token}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps every text color at 4.5:1 on the surfaces and tints it sits on", () => {
    const surfaces = ["--paper", "--surface", "--surface-warm"];
    for (const text of ["--ink", "--muted", "--primary", "--primary-dark", "--cinnabar", "--cinnabar-dark", "--amber", "--jade", "--proper-name"]) {
      for (const surface of surfaces) {
        expect(contrast(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const hue of ["--primary", "--cinnabar", "--amber", "--jade", "--proper-name"]) {
      expect(contrast(hue, `${hue}-soft`), `${hue} on its soft tint`).toBeGreaterThanOrEqual(4.5);
    }
    for (const fill of ["--primary", "--primary-dark", "--ink"]) {
      expect(contrast("--surface", fill), `button text on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
    // The learner's chat bubble and the landing's field are raspberry: their light text must still read.
    for (const text of ["--primary-soft", "--assessment-needs-work", "--jade-soft"]) {
      expect(contrast(text, "--primary"), `${text} on --primary`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses the same pack tints and needs-work feedback color as the app", () => {
    for (const token of ["--cinnabar-soft", "--jade-soft", "--amber-soft", "--proper-name-soft"]) {
      expect(app).toContain(`--pack-soft: var(${token})`);
      expect(landing).toContain(`--pack-paper: var(${token})`);
    }
    expect(readSource("src/styles/conversation.css")).toContain("--assessment-color: var(--assessment-needs-work)");
    expect(declarations(landing, "lp-naturalness summary")).toContain("color: var(--assessment-needs-work)");
  });
});

describe("header layering", () => {
  it("never animates an ancestor of the account menu, which would trap it under the card", () => {
    // A filled opacity or transform animation turns the element into a stacking
    // context, so the menu's z-index would only count inside it.
    const ancestors = ["header-tools", "account-area", "account-menu-wrap"];
    for (const rule of app.matchAll(/([^{}]+)\{([^}]*animation:[^}]*)\}/g)) {
      const selectors = rule[1].split(",").map((selector) => selector.trim());
      for (const selector of selectors) {
        const subject = selector.split(/\s*>\s*|\s+/).at(-1) ?? "";
        expect(ancestors, `${selector} animates an account menu ancestor`).not.toContain(subject.replace(/^\./, ""));
      }
    }
  });

  it("keeps the page out of tab transitions so iOS never cuts off the scrolled header", () => {
    expect(app).toMatch(/:root \{\s*view-transition-name: none;/);
    expect(app).not.toMatch(/::view-transition-(?:old|new|group)\(root\)/);
  });
});

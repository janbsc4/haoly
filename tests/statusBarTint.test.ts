import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const styles = ["global.css", "study-quiet.css", "conversation.css"].map((file) => [
  file,
  readFileSync(`src/styles/${file}`, "utf8"),
] as const);

// Every rule as [selector, declarations], media queries flattened.
function rules(css: string): Array<[string, string]> {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => [
    match[1].trim(),
    match[2],
  ]);
}

// WebKit tints the status bar with the last fixed element that touched the
// top of the page for as long as that element renders, even once it is no
// longer fixed (issue #17). The chat pins the app to the screen on phones, so
// the pinned element must be one that stops rendering when the chat closes.
describe("the element the chat pins to the screen", () => {
  it("is the chat frame, never the app shell that stays after the chat closes", () => {
    for (const [file, css] of styles) {
      for (const [selector, declarations] of rules(css)) {
        if (!/position:\s*fixed/.test(declarations)) continue;
        // The element a selector styles is its last compound selector.
        const styled = selector.split(",").map((part) => part.trim().split(/\s+/).at(-1));
        expect(styled.filter((element) => element?.includes(".app-shell")), `${file}: ${selector}`).toEqual([]);
      }
    }
    const conversation = rules(styles[2][1]);
    expect(conversation.find(([selector]) => selector === ".app-frame--chat")?.[1]).toMatch(/position:\s*fixed/);
  });

  it("renders nothing of its own while the chat is closed", () => {
    const frame = rules(styles[2][1]).filter(([selector]) => selector === ".app-frame");
    expect(frame.map(([, declarations]) => declarations.trim())).toEqual(["display: contents;"]);
  });
});

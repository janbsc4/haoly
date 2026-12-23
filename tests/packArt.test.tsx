import { readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CardPackBooster } from "../src/components/CardPackBooster";
import { packArt } from "../src/components/packArt";
import { loadCardPackData } from "../src/data/loadCardPacks";
import { loadFlashcards } from "../src/data/loadFlashcards";

const { packs } = loadCardPackData(loadFlashcards());

describe("pack art", () => {
  it("draws a scene for every Card Pack and none for packs that don't exist", () => {
    expect(Object.keys(packArt).sort()).toEqual(packs.map((pack) => pack.id).sort());
  });

  it("uses only the shared palette classes, so every scene stays in one style", () => {
    const css = readFileSync("src/styles/packs.css", "utf8");
    const markup = Object.values(packArt)
      .map((scene) => renderToStaticMarkup(scene))
      .join("");
    expect(markup).not.toMatch(/(?:fill|stroke|style)=/);
    const classes = new Set([...markup.matchAll(/class="([^"]+)"/g)].flatMap((match) => match[1].split(" ")));
    for (const className of classes) {
      expect(css, `.${className} needs a rule in packs.css`).toContain(`.${className} {`);
    }
  });

  it("holds a sealed pack shut with its Hanzi and shows it on the card once opened", async () => {
    const { container, rerender } = render(<CardPackBooster pack={packs[0]} />);
    await expect.poll(() => container.querySelector(".booster-pack__front g")?.childElementCount).toBeGreaterThan(0);
    expect(container.querySelector(".booster-pack__seal")).toHaveTextContent(packs[0].mark);
    expect(container.querySelector(".booster-pack__card")).toBeNull();

    rerender(<CardPackBooster pack={packs[0]} state="opened" />);
    expect(container.querySelector(".booster-pack__seal")).toBeNull();
    expect(container.querySelector(".booster-pack__card")).toHaveTextContent(packs[0].mark);
  });
});

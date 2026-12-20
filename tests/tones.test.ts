// @vitest-environment node
import { readFileSync } from "node:fs";
import Papa from "papaparse";

import { listeningItem } from "../src/lib/listening";
import { markTone, parsePinyin, spokenTones, writePinyin, type Tone } from "../src/lib/tones";
import type { Flashcard } from "../src/types";

function syllablesOf(pinyin: string) {
  return parsePinyin(pinyin)?.map((syllable) => `${syllable.base}${syllable.tone}`).join(" ");
}

describe("reading pinyin into syllables and tones", () => {
  it("splits words into syllables and reads an unmarked syllable as the neutral tone", () => {
    expect(syllablesOf("xuésheng")).toBe("xue2 sheng5");
    expect(syllablesOf("zěnmeyàng")).toBe("zen3 me5 yang4");
    expect(syllablesOf("kāfēitīng")).toBe("ka1 fei1 ting1");
  });

  it("starts a syllable with a, o or e inside a word only after an apostrophe", () => {
    expect(syllablesOf("dàngāo")).toBe("dan4 gao1");
    expect(syllablesOf("Xī'ān")).toBe("xi1 an1");
    expect(syllablesOf("Wǎn'ān!")).toBe("wan3 an1");
    expect(syllablesOf("érzi")).toBe("er2 zi5");
  });

  it("keeps ü, with or without a tone mark", () => {
    expect(syllablesOf("měinǚ")).toBe("mei3 nü3");
    expect(syllablesOf("lǜsè")).toBe("lü4 se4");
  });

  it("ignores capitals and punctuation, and writes the words back as they were spaced", () => {
    const syllables = parsePinyin("Nǐ hǎo, Zhōngguó!");
    expect(syllables && writePinyin(syllables)).toBe("nǐ hǎo zhōngguó");
  });

  it("rejects text that is not plain pinyin", () => {
    expect(parsePinyin("Jan")).toBeNull();
    expect(parsePinyin("García")).toBeNull();
    expect(parsePinyin("nǎlǐ / nǎr")).toBeNull();
    expect(parsePinyin("")).toBeNull();
  });
});

describe("tones as said aloud", () => {
  const spoken = (pinyin: string) => {
    const syllables = parsePinyin(pinyin);
    return syllables && writePinyin(syllables, spokenTones(syllables));
  };

  it("says a third tone before another third tone as a second tone", () => {
    expect(spoken("nǐ hǎo")).toBe("ní hǎo");
    expect(spoken("xǐzǎo")).toBe("xízǎo");
  });

  it("raises every third tone in a run but the last", () => {
    expect(spoken("wǒ hěn hǎo")).toBe("wó hén hǎo");
  });

  it("stops at punctuation and at a neutral tone", () => {
    expect(spoken("Nǐ hǎo, wǒ jiào")).toBe("ní hǎo wǒ jiào");
    expect(spoken("nǎinai hǎo")).toBe("nǎinai hǎo");
  });

  it("leaves 一 and 不 as written, since the dataset already writes their changes", () => {
    expect(spoken("yìbān")).toBe("yìbān");
    expect(spoken("yī yuè")).toBe("yī yuè");
  });
});

describe("writing tone marks", () => {
  it.each<[string, Tone, string]>([
    ["hao", 3, "hǎo"],
    ["xue", 2, "xué"],
    ["dou", 4, "dòu"],
    ["gui", 4, "guì"],
    ["liu", 2, "liú"],
    ["lü", 4, "lǜ"],
    ["ma", 5, "ma"],
  ])("marks %s with tone %i as %s", (base, tone, written) => {
    expect(markTone(base, tone)).toBe(written);
  });
});

describe("the card dataset", () => {
  const cards = Papa.parse<Flashcard>(readFileSync("chino_flashcards.csv", "utf8"), {
    header: true,
    skipEmptyLines: true,
  }).data;

  it("lines up one syllable per character on every card spoken only in Chinese characters, except erhua", () => {
    const items = cards.filter((card) => card.tipo !== "concepto").map(listeningItem);
    // Erhua (这儿 zhèr) merges 儿 into the syllable before it; those cards get meaning rounds only.
    const erhua = /.儿/u;
    const allChinese = items.filter((item) => !/[A-Za-z]/.test(item.hanzi) && !erhua.test(item.hanzi));
    const misaligned = allChinese
      .filter((item) => item.syllables === null)
      .map((item) => `${item.card.id} ${item.hanzi} ${item.pinyin}`);

    expect(misaligned, "Tone drills need these cards' pinyin to split into one syllable per character").toEqual([]);
    expect(allChinese.length).toBeGreaterThan(200);
  });
});

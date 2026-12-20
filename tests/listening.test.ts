// @vitest-environment node
import {
  buildDrill,
  listeningItem,
  meaningOptions,
  pinyinOptions,
  toneResults,
  type ChoiceRound,
  type DrillRequest,
  type ToneRound,
} from "../src/lib/listening";
import { parsePinyin, writePinyin } from "../src/lib/tones";
import type { Flashcard } from "../src/types";

function card(id: string, hanzi: string, pinyin: string, espanol: string, tipo: Flashcard["tipo"] = "palabra"): Flashcard {
  return {
    id,
    tipo,
    tema: "test",
    hanzi,
    pinyin,
    espanol,
    explicacion: "",
    ejemplo_hanzi: "",
    ejemplo_pinyin: "",
    ejemplo_espanol: "",
    pagina: "1",
    etiquetas: "",
    nombres_propios: "",
    ingles: `${espanol} (en)`,
    explicacion_ingles: "",
    ejemplo_ingles: "",
    etiquetas_ingles: "",
  };
}

const nihao = card("FC001", "你好", "nǐ hǎo", "hola");
const xie = card("FC002", "谢谢", "xièxie", "gracias");
const ma = card("FC003", "妈", "mā", "mamá");
const lao = card("FC004", "老师", "lǎoshī", "profesor");
const longPhrase = card("FC005", "你叫什么名字？", "Nǐ jiào shénme míngzi?", "¿Cómo te llamas?", "frase");
const rule = card("FC006", "吗", "ma", "¿Cómo se hace una pregunta?", "concepto");
const closed = card("FC007", "猫", "māo", "gato");
const named = card("FC008", "我叫Jan。", "Wǒ jiào Jan.", "Me llamo Jan.", "frase");
const particle = card("FC010", "们", "men", "plural de personas");

const cards = [nihao, xie, ma, lao, longPhrase, rule, closed, named, particle];
const packIdByCardId = Object.fromEntries(cards.map((item) => [item.id, item === closed ? "CP002" : "CP001"]));

function drill(overrides: Partial<DrillRequest>) {
  return buildDrill({
    kind: "tones",
    cards,
    openPackIds: new Set(["CP001"]),
    packIdByCardId,
    seenCardIds: new Set(),
    locale: "es",
    ...overrides,
  });
}

const ids = (rounds: { item: { card: Flashcard } }[]) => rounds.map((round) => round.item.card.id).sort();

describe("building a listening session", () => {
  it("draws only from Open Packs and never asks for a concept's sound", () => {
    expect(ids(drill({ kind: "meaning" }))).toEqual(["FC001", "FC002", "FC003", "FC004", "FC005", "FC008", "FC010"]);
  });

  it("keeps tones and pinyin to words of up to four syllables that line up with their characters", () => {
    expect(ids(drill({ kind: "tones" }))).toEqual(["FC001", "FC002", "FC003", "FC004"]);
    expect(ids(drill({ kind: "pinyin" }))).toEqual(["FC001", "FC002", "FC003", "FC004"]);
  });

  it("leaves particles that start on a neutral tone out of tones and pinyin, since alone they have no set tone", () => {
    expect(ids(drill({ kind: "tones" }))).not.toContain("FC010");
    expect(ids(drill({ kind: "meaning" }))).toContain("FC010");
  });

  it("fills the session with cards already met in Study before unseen ones", () => {
    const rounds = drill({ kind: "tones", rounds: 2, seenCardIds: new Set(["FC002", "FC004"]) });
    expect(ids(rounds)).toEqual(["FC002", "FC004"]);
  });

  it("stops at the session length", () => {
    expect(drill({ kind: "meaning", rounds: 3 })).toHaveLength(3);
  });

  it("points every choice round at its correct option", () => {
    for (const round of drill({ kind: "pinyin" }) as ChoiceRound[]) {
      expect(round.options[round.answer]).toBe(round.item.pinyin.toLowerCase());
    }
    for (const round of drill({ kind: "meaning", locale: "en" }) as ChoiceRound[]) {
      expect(round.options[round.answer]).toBe(round.item.card.ingles);
    }
  });

  it("plays the first form of a card that lists alternatives", () => {
    const item = listeningItem(card("FC009", "哪里／哪儿", "nǎlǐ / nǎr", "dónde"));
    expect(item.hanzi).toBe("哪里");
    expect(item.pinyin).toBe("nǎlǐ");
    expect(item.syllables).toHaveLength(2);
  });
});

describe("tone answers", () => {
  const [round] = drill({ kind: "tones", cards: [nihao] }) as ToneRound[];

  it("accepts the tones as written", () => {
    expect(toneResults(round, [3, 3])).toEqual([true, true]);
  });

  it("accepts the tones as heard after third-tone sandhi", () => {
    expect(toneResults(round, [2, 3])).toEqual([true, true]);
  });

  it("marks each wrong syllable", () => {
    expect(toneResults(round, [1, 4])).toEqual([false, false]);
    expect(toneResults(round, [4, 3])).toEqual([false, true]);
  });
});

describe("pinyin options", () => {
  const sequence = (values: number[]) => {
    let index = 0;
    return () => values[index++ % values.length];
  };

  it("offers the four tones of a one-syllable word", () => {
    const options = pinyinOptions(parsePinyin("mā") ?? [], sequence([0.1, 0.7, 0.4, 0.9]));
    expect([...options].sort()).toEqual(["má", "mà", "mā", "mǎ"].sort());
  });

  it("changes one tone per wrong option, so only the ear tells them apart", () => {
    const syllables = parsePinyin("lǎoshī") ?? [];
    const options = pinyinOptions(syllables);
    expect(options).toHaveLength(4);
    expect(new Set(options).size).toBe(4);
    expect(options).toContain("lǎoshī");
    for (const option of options) {
      const parsed = parsePinyin(option) ?? [];
      expect(parsed.map((syllable) => syllable.base)).toEqual(["lao", "shi"]);
      const changed = parsed.filter((syllable, index) => syllable.tone !== syllables[index].tone);
      expect(changed.length).toBeLessThanOrEqual(1);
    }
  });

  it("never offers a partly raised run of third tones as wrong, since 我很好 is often heard as wǒ hén hǎo", () => {
    const syllables = parsePinyin("wǒ hěn hǎo") ?? [];
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const options = pinyinOptions(syllables);
      expect(options).toContain("wǒ hěn hǎo");
      for (const heard of ["wǒ hén hǎo", "wó hěn hǎo", "wó hén hǎo"]) expect(options).not.toContain(heard);
    }
  });

  it("never offers the form said aloud as a wrong answer", () => {
    const syllables = parsePinyin("nǐ hǎo") ?? [];
    for (let attempt = 0; attempt < 20; attempt += 1) {
      expect(pinyinOptions(syllables)).not.toContain("ní hǎo");
    }
    expect(writePinyin(syllables)).toBe("nǐ hǎo");
  });
});

describe("meaning options", () => {
  it("offers four different meanings, preferring cards of the same type", () => {
    const pool = [nihao, xie, ma, lao, longPhrase].map(listeningItem);
    const options = meaningOptions(listeningItem(nihao), pool, "es");
    expect(options).toHaveLength(4);
    expect(new Set(options).size).toBe(4);
    expect(options).toContain("hola");
    expect(options).not.toContain("¿Cómo te llamas?");
  });

  it("never offers a homophone's meaning, since 他 and 她 sound the same", () => {
    const he = card("FC011", "他", "tā", "él");
    const she = card("FC012", "她", "tā", "ella");
    const it_ = card("FC013", "它", "tā", "pronombre para cosas");
    const pool = [he, she, it_, nihao, xie, ma, lao].map(listeningItem);
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const options = meaningOptions(listeningItem(he), pool, "es");
      expect(options).toHaveLength(4);
      expect(options).toContain("él");
      expect(options).not.toContain("ella");
      expect(options).not.toContain("pronombre para cosas");
    }
  });

  it("borrows meanings from closed packs when Open Packs hold fewer than four", () => {
    const [round] = drill({
      kind: "meaning",
      cards: [nihao, xie, closed, lao],
      packIdByCardId: { FC001: "CP001", FC002: "CP002", FC007: "CP002", FC004: "CP002" },
    }) as ChoiceRound[];
    expect(round.item.card.id).toBe("FC001");
    expect([...round.options].sort()).toEqual(["gato", "gracias", "hola", "profesor"]);
  });
});

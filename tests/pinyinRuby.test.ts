import { rubyReadings } from "../src/lib/pinyinRuby";

describe("Léi pinyin over each character", () => {
  it("gives each character its syllable from a sentence of joined words", () => {
    expect(rubyReadings("你喜欢喝茶吗？", "Nǐ xǐhuan hē chá ma?")).toEqual([
      "nǐ", "xǐ", "huan", "hē", "chá", "ma",
    ]);
  });

  it("splits joined syllables the way pinyin spelling requires", () => {
    expect(rubyReadings("现在", "xiànzài")).toEqual(["xiàn", "zài"]);
    expect(rubyReadings("方案", "fāng'àn")).toEqual(["fāng", "àn"]);
    expect(rubyReadings("女朋友", "nǚpéngyou")).toEqual(["nǚ", "péng", "you"]);
  });

  it("writes an erhua syllable over the character and its 儿", () => {
    expect(rubyReadings("你去哪儿？", "Nǐ qù nǎr?")).toEqual(["nǐ", "qù", "nǎ", "r"]);
  });

  it("skips Latin names that appear in both the Chinese and the pinyin", () => {
    expect(rubyReadings("我叫Dani。", "Wǒ jiào Dani.")).toEqual(["wǒ", "jiào"]);
  });

  it("declines to align pinyin that does not match the characters one to one", () => {
    expect(rubyReadings("我三点去。", "Wǒ sān diǎn qù.")).toEqual(["wǒ", "sān", "diǎn", "qù"]);
    expect(rubyReadings("我3点去。", "Wǒ sān diǎn qù.")).toBeNull();
    expect(rubyReadings("你好", "nǐ")).toBeNull();
  });
});

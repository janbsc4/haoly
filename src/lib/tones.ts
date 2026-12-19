/** 1–4 are the four tones; 5 is the neutral (light) tone, written without a mark. */
export type Tone = 1 | 2 | 3 | 4 | 5;

export const TONES: readonly Tone[] = [1, 2, 3, 4, 5];

export interface Syllable {
  /** Toneless letters with ü kept, e.g. "lü" or "hao". */
  base: string;
  tone: Tone;
  /** What separates this syllable from the previous one when written: "" inside a word, " " between words. */
  joiner: "" | " ";
  /** True when punctuation ends the phrase after this syllable, which stops tone sandhi. */
  phraseEnd: boolean;
}

// Every standard Mandarin syllable, toneless, with ü written as v so the table stays ASCII.
const SYLLABLES = new Set(
  `a ai an ang ao
  ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu
  ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo
  da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan dui dun duo
  e ei en eng er
  fa fan fang fei fen feng fo fou fu
  ga gai gan gang gao ge gei gen geng gong gou gu gua guai guan guang gui gun guo
  ha hai han hang hao he hei hen heng hong hou hu hua huai huan huang hui hun huo
  ji jia jian jiang jiao jie jin jing jiong jiu ju juan jue jun
  ka kai kan kang kao ke kei ken keng kong kou ku kua kuai kuan kuang kui kun kuo
  la lai lan lang lao le lei leng li lia lian liang liao lie lin ling liu lo long lou lu luan lun luo lv lve
  ma mai man mang mao me mei men meng mi mian miao mie min ming miu mo mou mu
  na nai nan nang nao ne nei nen neng ni nian niang niao nie nin ning niu nong nou nu nuan nuo nv nve
  o ou
  pa pai pan pang pao pei pen peng pi pian piao pie pin ping po pou pu
  qi qia qian qiang qiao qie qin qing qiong qiu qu quan que qun
  ran rang rao re ren reng ri rong rou ru rua ruan rui run ruo
  sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo
  ta tai tan tang tao te teng ti tian tiao tie ting tong tou tu tuan tui tun tuo
  wa wai wan wang wei wen weng wo wu
  xi xia xian xiang xiao xie xin xing xiong xiu xu xuan xue xun
  ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun
  za zai zan zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo`
    .split(/\s+/),
);
const LONGEST_SYLLABLE = 6;

// Combining marks left after NFD decomposition of a tone-marked vowel.
const TONE_BY_MARK: Record<string, Tone> = { "\u0304": 1, "\u0301": 2, "\u030c": 3, "\u0300": 4 };
const MARK_BY_TONE: Record<Tone, string> = { 1: "\u0304", 2: "\u0301", 3: "\u030c", 4: "\u0300", 5: "" };
const DIAERESIS = "\u0308";
const PHRASE_PUNCTUATION = /[,.!?;:，。！？；：、]/;

interface Letter {
  char: string;
  tone: Tone | null;
  wordStart: boolean;
}

/** Splits written pinyin into letters (ü as v), remembering which carry a tone mark and where words start. */
function lettersOf(pinyin: string): { letters: Letter[]; phraseEnds: Set<number> } | null {
  const letters: Letter[] = [];
  const phraseEnds = new Set<number>();
  let wordStart = true;
  for (const char of pinyin.normalize("NFD").toLowerCase()) {
    if (/[a-z]/.test(char)) {
      letters.push({ char, tone: null, wordStart });
      wordStart = false;
    } else if (char === DIAERESIS) {
      const previous = letters.at(-1);
      if (previous?.char !== "u") return null;
      previous.char = "v";
    } else if (char in TONE_BY_MARK) {
      const previous = letters.at(-1);
      if (!previous || previous.tone !== null) return null;
      previous.tone = TONE_BY_MARK[char];
    } else if (/[\s'’-]/.test(char)) {
      wordStart = true;
    } else if (PHRASE_PUNCTUATION.test(char)) {
      if (letters.length > 0) phraseEnds.add(letters.length);
      wordStart = true;
    } else {
      // Digits, slashes or other scripts: not plain pinyin.
      return null;
    }
  }
  return { letters, phraseEnds };
}

/**
 * Pinyin writes syllables of one word together ("zěnmeyàng"), so split each
 * word into dictionary syllables. A syllable starting with a, o or e may only
 * open a word, since mid-word ones need an apostrophe (Xī'ān), which settles
 * cases like dàngāo: dàn·gāo, never dàng·āo. Each syllable carries at most one
 * tone mark. Longest syllables are tried first.
 */
function segment(letters: Letter[], start: number, memo: Map<number, number[] | null>): number[] | null {
  if (start === letters.length) return [];
  const cached = memo.get(start);
  if (cached !== undefined) return cached;
  let result: number[] | null = null;
  for (let length = Math.min(LONGEST_SYLLABLE, letters.length - start); length >= 1 && !result; length -= 1) {
    const end = start + length;
    const slice = letters.slice(start, end);
    if (slice.slice(1).some((letter) => letter.wordStart)) continue;
    if (end < letters.length && !letters[end].wordStart && /[aoe]/.test(letters[end].char)) continue;
    if (slice.filter((letter) => letter.tone !== null).length > 1) continue;
    if (!SYLLABLES.has(slice.map((letter) => letter.char).join(""))) continue;
    const rest = segment(letters, end, memo);
    if (rest) result = [length, ...rest];
  }
  memo.set(start, result);
  return result;
}

/** Reads written pinyin into syllables with their tones, or null when it is not plain pinyin. */
export function parsePinyin(pinyin: string): Syllable[] | null {
  const parsed = lettersOf(pinyin);
  if (!parsed || parsed.letters.length === 0) return null;
  const { letters, phraseEnds } = parsed;
  const lengths = segment(letters, 0, new Map());
  if (!lengths) return null;
  const syllables: Syllable[] = [];
  let start = 0;
  for (const length of lengths) {
    const slice = letters.slice(start, start + length);
    start += length;
    syllables.push({
      base: slice.map((letter) => letter.char).join("").replaceAll("v", "ü"),
      tone: slice.find((letter) => letter.tone !== null)?.tone ?? 5,
      joiner: syllables.length > 0 && slice[0].wordStart ? " " : "",
      phraseEnd: phraseEnds.has(start),
    });
  }
  return syllables;
}

/**
 * Third-tone sandhi: a third tone followed by another third tone is said as a
 * second tone (nǐ hǎo sounds like ní hǎo). In a run of third tones every one
 * but the last rises, which is how speech synthesis reads them too.
 * Punctuation and neutral tones break a run. Sandhi for 一 and 不 is already
 * written in this dataset's pinyin (yìbān), so it needs no rule here.
 */
export function spokenTones(syllables: readonly Syllable[]): Tone[] {
  return syllables.map((syllable, index) => {
    const next = syllables[index + 1];
    return syllable.tone === 3 && next?.tone === 3 && !syllable.phraseEnd ? 2 : syllable.tone;
  });
}

/** Writes a syllable with its tone mark: on a or e, on the o of ou, otherwise on the last vowel. */
export function markTone(base: string, tone: Tone): string {
  const mark = MARK_BY_TONE[tone];
  const aOrE = base.search(/[ae]/);
  const target = aOrE >= 0
    ? aOrE
    : base.includes("ou")
      ? base.indexOf("ou")
      : Math.max(...["i", "o", "u", "ü"].map((vowel) => base.lastIndexOf(vowel)));
  if (!mark || target < 0) return base;
  return (base.slice(0, target + 1) + mark + base.slice(target + 1)).normalize("NFC");
}

/** Writes syllables back as pinyin, lower case, with the given tones (their own by default). */
export function writePinyin(syllables: readonly Syllable[], tones: readonly Tone[] = syllables.map((s) => s.tone)): string {
  return syllables.map((syllable, index) => syllable.joiner + markTone(syllable.base, tones[index])).join("");
}

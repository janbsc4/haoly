// Every standard Mandarin syllable without tones. Interjections such as m, n
// and ng are left out so they can never split a real syllable in two.
export const PINYIN_SYLLABLES: ReadonlySet<string> = new Set(
  (
    "a ai an ang ao ba bai ban bang bao bei ben beng bi bian biao bie bin bing bo bu " +
    "ca cai can cang cao ce cen ceng cha chai chan chang chao che chen cheng chi chong " +
    "chou chu chua chuai chuan chuang chui chun chuo ci cong cou cu cuan cui cun cuo " +
    "da dai dan dang dao de dei den deng di dia dian diao die ding diu dong dou du duan " +
    "dui dun duo e ei en eng er fa fan fang fei fen feng fo fou fu ga gai gan gang gao " +
    "ge gei gen geng gong gou gu gua guai guan guang gui gun guo ha hai han hang hao he " +
    "hei hen heng hong hou hu hua huai huan huang hui hun huo ji jia jian jiang jiao jie " +
    "jin jing jiong jiu ju juan jue jun ka kai kan kang kao ke kei ken keng kong kou ku " +
    "kua kuai kuan kuang kui kun kuo la lai lan lang lao le lei leng li lia lian liang " +
    "liao lie lin ling liu lo long lou lu luan lun luo lü lüe ma mai man mang mao me mei " +
    "men meng mi mian miao mie min ming miu mo mou mu na nai nan nang nao ne nei nen neng " +
    "ni nian niang niao nie nin ning niu nong nou nu nuan nuo nü nüe o ou pa pai pan pang " +
    "pao pei pen peng pi pian piao pie pin ping po pou pu qi qia qian qiang qiao qie qin " +
    "qing qiong qiu qu quan que qun ran rang rao re ren reng ri rong rou ru rua ruan rui " +
    "run ruo sa sai san sang sao se sen seng sha shai shan shang shao she shei shen sheng " +
    "shi shou shu shua shuai shuan shuang shui shun shuo si song sou su suan sui sun suo " +
    "ta tai tan tang tao te tei teng ti tian tiao tie ting tong tou tu tuan tui tun tuo " +
    "wa wai wan wang wei wen weng wo wu xi xia xian xiang xiao xie xin xing xiong xiu xu " +
    "xuan xue xun ya yan yang yao ye yi yin ying yo yong you yu yuan yue yun za zai zan " +
    "zang zao ze zei zen zeng zha zhai zhan zhang zhao zhe zhei zhen zheng zhi zhong zhou " +
    "zhu zhua zhuai zhuan zhuang zhui zhun zhuo zi zong zou zu zuan zui zun zuo"
  ).split(" "),
);
const LONGEST_SYLLABLE = 6;
const HAN = /\p{Script=Han}/u;

interface Syllable {
  text: string;
  // An erhua syllable such as nǎr, written over two characters: 哪儿.
  erhua: boolean;
}

function toneless(character: string): string {
  return character
    .normalize("NFD")
    .replace(/[̀́̄̌]/g, "")
    .normalize("NFC")
    .toLowerCase();
}

/**
 * Splits one pinyin word into syllables, preferring the fewest. Pinyin needs
 * an apostrophe before a syllable starting with a, o or e inside a word, so
 * without one such a syllable can only start the word: xian, never xi'an.
 */
function wordSyllables(word: string): Syllable[] | null {
  const letters = Array.from(word.normalize("NFC"));
  const plain = letters.map(toneless);
  const best: Array<{ count: number; previous: number; erhua: boolean } | null> = [
    { count: 0, previous: -1, erhua: false },
  ];

  for (let end = 1; end <= plain.length; end += 1) {
    best[end] = null;
    for (let start = Math.max(0, end - LONGEST_SYLLABLE - 1); start < end; start += 1) {
      const before = best[start];
      if (!before) continue;
      if (start > 0 && /[aoe]/.test(plain[start])) continue;
      let candidate = plain.slice(start, end).join("");
      const erhua = end === plain.length && candidate.length > 2 && candidate.endsWith("r") &&
        !PINYIN_SYLLABLES.has(candidate);
      if (erhua) candidate = candidate.slice(0, -1);
      if (!PINYIN_SYLLABLES.has(candidate)) continue;
      const current = best[end];
      if (!current || before.count + 1 < current.count) {
        best[end] = { count: before.count + 1, previous: start, erhua };
      }
    }
  }

  const syllables: Syllable[] = [];
  for (let end = plain.length; end > 0; ) {
    const step = best[end];
    if (!step) return null;
    syllables.unshift({
      text: letters.slice(step.previous, end).join("").toLowerCase(),
      erhua: step.erhua,
    });
    end = step.previous;
  }
  return syllables;
}

/**
 * Lines up a pinyin sentence with the Chinese it reads, returning one
 * lowercase reading per Han character, or null when they do not match one to
 * one. Latin words that are not pinyin, such as names, are skipped on both sides.
 */
export function rubyReadings(chinese: string, pinyin: string): string[] | null {
  const characters = Array.from(chinese).filter((character) => HAN.test(character));
  const latinWords = new Set(chinese.match(/\p{Script=Latin}+/gu));
  const syllables = pinyin
    .split(/[^\p{L}\p{M}]+/u)
    .filter((word) => word && !latinWords.has(word))
    .flatMap((word) => wordSyllables(word) ?? []);

  const readings: string[] = [];
  let next = 0;
  for (let index = 0; index < characters.length; index += 1) {
    const syllable = syllables[next];
    if (!syllable) return null;
    next += 1;
    if (syllable.erhua && characters[index + 1] === "儿") {
      readings.push(syllable.text.slice(0, -1), syllable.text.slice(-1));
      index += 1;
    } else {
      readings.push(syllable.text);
    }
  }
  return next === syllables.length ? readings : null;
}

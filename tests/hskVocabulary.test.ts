import { loadCardPackData } from "../src/data/loadCardPacks";
import { loadFlashcards } from "../src/data/loadFlashcards";

// HSK 2.0 word lists for levels 1 and 2, as published in complete-hsk-vocabulary
// (MIT). Source, version and licence: docs/hsk-vocabulary.md.
const HSK_WORDS = {
  1: "爱 八 爸爸 杯子 北京 本 不客气 不 菜 茶 吃 出租车 打电话 大 的 点 电脑 电视 电影 东西 都 读 对不起 多 多少 儿子 二 饭馆 飞机 分钟 高兴 个 工作 狗 汉语 好 喝 和 很 后面 回 会 火车站 几 家 叫 今天 九 开 看 看见 块 来 老师 了 冷 里 零 六 妈妈 吗 买 猫 没 没关系 米饭 明天 名字 哪 那 呢 能 你 年 女儿 朋友 漂亮 苹果 七 钱 前面 请 去 热 人 认识 日 三 商店 上 上午 少 谁 什么 十 时候 是 书 水 水果 睡觉 说话 四 岁 他 她 太 天气 听 同学 喂 我 我们 五 喜欢 下 下午 下雨 先生 现在 想 小 小姐 些 写 谢谢 星期 学生 学习 学校 一 衣服 医生 医院 椅子 有 月 在 再见 怎么 怎么样 这 中国 中午 住 桌子 字 昨天 坐 做",
  2: "吧 白 百 帮助 报纸 比 别 长 唱歌 出 穿 船 次 从 错 打篮球 大家 但是 到 得 弟弟 第一 懂 房间 非常 服务员 高 告诉 哥哥 给 公共汽车 公斤 公司 贵 还 孩子 好吃 号 黑 红 欢迎 回答 机场 鸡蛋 件 教室 姐姐 介绍 进 近 就 觉得 咖啡 开始 考试 可能 可以 课 快 快乐 累 离 两 路 旅游 卖 慢 忙 每 妹妹 门 男人 您 牛奶 女人 旁边 跑步 便宜 票 妻子 起床 千 晴 去年 让 上班 身体 生病 生日 时间 事情 手表 手机 送 所以 它 踢 题 跳舞 外 完 玩 晚上 为 问 问题 西瓜 希望 洗 向 小时 笑 新 姓 休息 雪 颜色 眼睛 羊肉 药 要 也 已经 一起 意思 阴 因为 游泳 右边 鱼 元 远 运动 再 早上 张 丈夫 找 着 真 正在 知道 准备 自行车 走 最 左边",
} as const;

// Words taught in the form a beginner actually meets them.
const PRESENTED_AS: Record<string, string> = { 为: "为什么", 踢: "踢足球" };

const HSK_PACK_IDS = ["CP012", "CP013", "CP014", "CP015", "CP016", "CP017", "CP018", "CP019", "CP020", "CP021"];

function hanziForms(hanzi: string): string[] {
  return hanzi.split(/[／/]/).map((form) => form.replace(/[。！？，\s]/g, ""));
}

describe("HSK 1–2 vocabulary", () => {
  const cards = loadFlashcards();
  const { packs, packIdByCardId } = loadCardPackData(cards);
  const hskCards = cards.filter((card) => /(^|;)hsk[12](;|$)/.test(card.etiquetas));

  it.each([1, 2] as const)("teaches every HSK %i word with its own word or phrase card", (level) => {
    const taught = new Set(
      cards.filter((card) => card.tipo !== "concepto").flatMap((card) => hanziForms(card.hanzi)),
    );
    const words = HSK_WORDS[level].split(" ");
    const untaught = words.filter((word) => !taught.has(PRESENTED_AS[word] ?? word));

    expect(new Set(words).size).toBe(words.length);
    expect(untaught).toEqual([]);
  });

  it("keeps the HSK cards in one block right after the original class notes, FC247–FC464", () => {
    // Later class-note cards append after this block, so only the block itself is pinned.
    expect(hskCards.map((card) => card.id)).toEqual(cards.slice(246, 464).map((card) => card.id));
  });

  it("never gives two word or phrase cards the same Hanzi", () => {
    const idsByForm = new Map<string, string[]>();
    for (const card of cards.filter((candidate) => candidate.tipo !== "concepto")) {
      for (const form of hanziForms(card.hanzi)) {
        idsByForm.set(form, [...(idsByForm.get(form) ?? []), card.id]);
      }
    }

    expect([...idsByForm].filter(([, ids]) => ids.length > 1)).toEqual([]);
  });

  it("files each HSK card in a pack titled with its level", () => {
    const packById = new Map(packs.map((pack) => [pack.id, pack]));
    const misfiled = hskCards.filter((card) => {
      const level = card.etiquetas.match(/hsk([12])/)![1];
      const pack = packById.get(packIdByCardId[card.id])!;
      return !pack.title.es.startsWith(`HSK ${level} ·`) || !pack.title.en.startsWith(`HSK ${level} ·`);
    });

    expect(misfiled.map((card) => card.id)).toEqual([]);
    expect([...new Set(hskCards.map((card) => packIdByCardId[card.id]))]).toEqual(HSK_PACK_IDS);
    expect(hskCards.every((card) => card.etiquetas_ingles.includes("hsk"))).toBe(true);
  });
});

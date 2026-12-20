import { loadCardPackData } from "../src/data/loadCardPacks";
import { loadFlashcards } from "../src/data/loadFlashcards";

// HSK 3.0 word lists for levels 1 and 2 in the syllabus used from 2026, as published
// in complete-hsk-vocabulary (MIT, levels newest-1 and newest-2). Source, version and
// licence: docs/hsk-vocabulary.md.
const HSK_WORDS = {
  1: "爱 八 爸爸 吧 白天 百 半 包子 杯子 本 边 便宜 病 不 不客气 不要 菜 茶 唱 超市 车 吃 出租车 穿 打电话 大 大家 大学 大学生 到 的 弟弟 第 点 电话 电脑 电视 电影 电影院 店 东西 都 读 读书 对 对不起 多 多少 儿子 二 饭 饭店 房间 飞机 非常 分 分钟 高兴 哥哥 歌 个 给 工作 公司 狗 贵 国 还 孩子 汉语 汉字 好 好吃 好看 好听 好玩儿 号 喝 和 很 后 回 会 火车 鸡蛋 几 家 家人 见 件 饺子 叫 姐姐 今年 今天 九 觉得 开 开车 看 看病 看见 可以 课 口 块 来 老师 了 冷 里 两 零 六 妈妈 吗 买 卖 忙 猫 没关系 没有 妹妹 们 米饭 面包 面条儿 名字 明年 明天 哪 哪儿 哪里 哪些 那 那边 那儿 那里 那些 男 男朋友 呢 能 你 你们 年 您 牛奶 女 女儿 女朋友 女士 朋友 漂亮 苹果 七 起床 千 前 钱 请 请问 去 去年 热 人 认识 日 三 商店 上 上班 上课 上午 上学 少 什么 生病 十 时候 时间 事 是 手机 书 书店 谁 水 水果 睡 睡觉 说 说话 四 岁 他 他们 它 它们 她 她们 太 天 天气 听 听见 同学 外 外边 玩 晚 晚饭 晚上 喂 问 问题 我 我们 五 午饭 喜欢 下 下班 下课 下午 下雨 先生 现在 想 小 小朋友 小时 小学 小学生 些 写 谢谢 新 星期 星期日 星期天 休息 学 学生 学习 学校 雪 要 也 一 一半 一点儿 一些 衣服 医生 医院 椅子 有 有的 有点儿 有些 雨 元 月 再 再见 在 早 早饭 早上 怎么 怎么样 找 这 这边 这儿 这里 这些 真 正在 知道 只 中国 中文 中午 中学 中学生 住 桌子 字 昨天 坐 做 做饭",
  2: "啊 爱好 白色 班 帮 帮忙 包 本子 比 笔 别 不错 不好意思 车站 出 出国 出来 出门 出去 床 词 次 从 从小 错 打 打车 打开 但 但是 地 地铁 得 等 懂 动 饭馆 飞 高 高中 告诉 个子 跟 公交车 过 过来 过年 过去 还是 黑色 红茶 红色 后面 花 画 坏 回来 回去 机场 机票 记得 间 教 教室 介绍 近 进 进来 进去 经常 酒店 就 咖啡 开始 开学 考 考试 可能 裤子 快 快乐 快要 篮球 累 离 里面 楼 路 路上 旅游 绿茶 绿色 慢 没意思 每 门 门口 门票 面 名 拿 那么 那样 奶茶 奶奶 男孩儿 鸟 女孩儿 旁边 跑 跑步 票 妻子 起来 前面 晴 球 让 肉 商场 上来 上面 上去 上网 身体 生日 时 事情 手 手表 书包 舒服 送 虽然 所以 疼 踢 题 条 跳舞 头 外国 外面 完 万 网上 往 忘 为什么 位 希望 洗 洗手间 下来 下面 下去 小孩儿 小时候 笑 姓 姓名 颜色 眼睛 药 药店 爷爷 一会儿 一起 已经 意思 因为 阴 游 游泳 有时 有意思 右 右边 鱼 远 运动 站 长 丈夫 这么 这样 着 正 周 准备 自己 走 走路 足球 最 左 左边",
} as const;

// HSK 2.0 level 1–2 words that the 2026 lists dropped. They stay in the deck, in the
// extra pack or folded into the card of their 2026 form (红 into 红色).
const HSK2_ONLY_WORDS =
  "北京 火车站 没 小姐 白 帮助 报纸 唱歌 船 打篮球 第一 服务员 公共汽车 公斤 黑 红 欢迎 回答 男人 女人 为 西瓜 向 羊肉 张 自行车";

// Words taught in the form a beginner actually meets them.
const PRESENTED_AS: Record<string, string> = {
  唱: "唱歌",
  睡: "睡觉",
  第: "第一",
  面条儿: "面条",
  踢: "踢足球",
  足球: "踢足球",
  篮球: "打篮球",
  为: "为什么",
};

const HSK_PACK_IDS = Array.from({ length: 16 }, (_, index) => `CP${String(index + 12).padStart(3, "0")}`);
const EXTRA_PACK_ID = "CP028";

function hanziForms(hanzi: string): string[] {
  return hanzi.split(/[／/]/).map((form) => form.replace(/[。！？，\s]/g, ""));
}

function lowestLevelTaught(hanzi: string): 1 | 2 | undefined {
  const forms = hanziForms(hanzi);
  const words = ([1, 2] as const).map((level) =>
    HSK_WORDS[level].split(" ").filter((word) => forms.includes(PRESENTED_AS[word] ?? word)),
  );
  return words[0].length > 0 ? 1 : words[1].length > 0 ? 2 : undefined;
}

describe("HSK 1–2 vocabulary", () => {
  const cards = loadFlashcards();
  const { packs, packIdByCardId } = loadCardPackData(cards);
  const wordCards = cards.filter((card) => card.tipo !== "concepto");
  const taught = new Set(wordCards.flatMap((card) => hanziForms(card.hanzi)));
  const hskCards = cards.filter((card) => /(^|;)hsk[12](;|$)/.test(card.etiquetas));
  const extraCards = cards.filter((card) => packIdByCardId[card.id] === EXTRA_PACK_ID);

  it.each([1, 2] as const)("teaches every HSK %i word with its own word or phrase card", (level) => {
    const words = HSK_WORDS[level].split(" ");
    const untaught = words.filter((word) => !taught.has(PRESENTED_AS[word] ?? word));

    expect(new Set(words).size).toBe(words.length);
    expect(untaught).toEqual([]);
  });

  it("keeps the HSK 2.0 words that the 2026 lists dropped", () => {
    const words = HSK2_ONLY_WORDS.split(" ");
    const dropped = words.filter((word) => !taught.has(PRESENTED_AS[word] ?? word));

    expect(words).toHaveLength(26);
    expect(dropped).toEqual([]);
  });

  it("tags each HSK card with the lowest level of the words it teaches", () => {
    const mistagged = hskCards
      .map((card) => ({ id: card.id, hanzi: card.hanzi, tag: Number(card.etiquetas.match(/hsk([12])/)![1]) }))
      .filter((card) => lowestLevelTaught(card.hanzi) !== card.tag);

    expect(mistagged).toEqual([]);
    expect(extraCards.filter((card) => lowestLevelTaught(card.hanzi) !== undefined).map((card) => card.hanzi)).toEqual([]);
  });

  it("keeps the HSK block right after the class notes: FC247–FC622, then the extra pack to FC638", () => {
    // Later class-note cards append after this block, so only the block itself is pinned.
    expect(hskCards.map((card) => card.id)).toEqual(cards.slice(246, 622).map((card) => card.id));
    expect(extraCards.map((card) => card.id)).toEqual(cards.slice(622, 638).map((card) => card.id));
  });

  it("never gives two word or phrase cards the same Hanzi", () => {
    const idsByForm = new Map<string, string[]>();
    for (const card of wordCards) {
      for (const form of hanziForms(card.hanzi)) {
        idsByForm.set(form, [...(idsByForm.get(form) ?? []), card.id]);
      }
    }

    expect([...idsByForm].filter(([, ids]) => ids.length > 1)).toEqual([]);
  });

  it("files each HSK card in a pack titled with its level, and the dropped words in an untagged extra pack", () => {
    const packById = new Map(packs.map((pack) => [pack.id, pack]));
    const misfiled = hskCards.filter((card) => {
      const level = card.etiquetas.match(/hsk([12])/)![1];
      const pack = packById.get(packIdByCardId[card.id])!;
      return !pack.title.es.startsWith(`HSK ${level} ·`) || !pack.title.en.startsWith(`HSK ${level} ·`);
    });
    const extraPack = packById.get(EXTRA_PACK_ID)!;

    expect(misfiled.map((card) => card.id)).toEqual([]);
    expect([...new Set(hskCards.map((card) => packIdByCardId[card.id]))]).toEqual(HSK_PACK_IDS);
    expect(hskCards.every((card) => /(^|;)hsk[12](;|$)/.test(card.etiquetas_ingles))).toBe(true);
    expect(extraCards.filter((card) => /hsk/.test(card.etiquetas + card.etiquetas_ingles))).toEqual([]);
    expect([extraPack.title.es, extraPack.title.en].filter((title) => /HSK/.test(title))).toEqual([]);
  });
});

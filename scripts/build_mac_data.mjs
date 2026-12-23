// Writes what the Mac app (mac/) takes from the web app, so neither side is
// maintained twice:
//   mac/Generated/library.json      cards, packs and interface copy
//   mac/Generated/study-rules.json  the web study rules' own answers, which the
//                                   Swift rules must reproduce (HaolyCoreTests)
// Both are gitignored and rebuilt by mac/build.sh and the "Mac app" workflow.
import { mkdir, writeFile } from "node:fs/promises";
import { runnerImport } from "vite";

const load = async (path) => (await runnerImport(path)).module;
const { loadFlashcards } = await load("./src/data/loadFlashcards.ts");
const { loadCardPackData } = await load("./src/data/loadCardPacks.ts");
const { messages } = await load("./src/lib/messages.ts");
const { highlightProperNames } = await load("./src/lib/properNames.ts");
const { rubyReadings } = await load("./src/lib/pinyinRuby.ts");
const study = await load("./src/lib/study.ts");

const cards = loadFlashcards();
const { packs, packIdByCardId } = loadCardPackData(cards);
const units = study.createStudyUnits(cards);
const locales = ["es", "en"];
const localized = (value) => Object.fromEntries(locales.map((locale) => [locale, value(locale)]));

// ---- library.json ----------------------------------------------------------------------------

/** Text with the ranges to show as proper names, in UTF-16 units as NSString counts them. */
function styled(text, properNames) {
  const names = [];
  let offset = 0;
  for (const segment of highlightProperNames(text, properNames)) {
    if (segment.properName) names.push([offset, segment.text.length]);
    offset += segment.text.length;
  }
  return names.length > 0 ? { text, names } : { text };
}

function chinese(hanzi, pinyin, properNames) {
  return {
    hanzi: styled(hanzi, properNames),
    pinyin: styled(pinyin, properNames),
    // One reading per Han character, or null when they do not line up.
    readings: rubyReadings(hanzi, pinyin),
  };
}

function libraryCard(card) {
  const text = (es, en) => ({ es: styled(es, card.nombres_propios), en: styled(en, card.nombres_propios) });
  return {
    id: card.id,
    kind: card.tipo,
    packId: packIdByCardId[card.id],
    word: chinese(card.hanzi, card.pinyin, card.nombres_propios),
    meaning: text(card.espanol, card.ingles),
    explanation: text(card.explicacion, card.explicacion_ingles),
    example: chinese(card.ejemplo_hanzi, card.ejemplo_pinyin, card.nombres_propios),
    exampleMeaning: text(card.ejemplo_espanol, card.ejemplo_ingles),
  };
}

function libraryPack(pack) {
  const unitCount = units.filter((unit) => packIdByCardId[unit.cardId] === pack.id).length;
  return {
    id: pack.id,
    title: pack.title,
    unitCount,
    confirmTitle: localized((locale) => messages[locale].packs.confirmTitle(pack.title[locale])),
    confirmBody: localized((locale) => messages[locale].packs.confirmBody(unitCount)),
    confirmOpen: localized((locale) => messages[locale].packs.confirmOpen(pack.title[locale])),
  };
}

function strings(locale) {
  const m = messages[locale];
  const plural = (label) => ({ one: label(1), other: label(2) });
  return {
    language: m.localeSwitcher.aria,
    study: m.views.study,
    toMeaning: m.directions.toMeaning,
    toHanzi: m.directions.toHanzi,
    concept: m.directions.concept,
    progressTemplate: m.session.progressLabel("{index}", "{total}"),
    promptEyebrow: m.card.promptEyebrow,
    reviewEyebrow: m.card.reviewEyebrow,
    answerTitle: m.card.answerTitle,
    pinyin: m.card.pinyin,
    explanation: m.card.explanation,
    example: m.card.example,
    speak: m.card.speak,
    favoriteAdd: m.card.favoriteAdd,
    favoriteRemove: m.card.favoriteRemove,
    reveal: m.session.reveal,
    spaceKey: m.session.spaceKey,
    skip: m.session.skip,
    missed: m.decisions.missed,
    recalled: m.decisions.recalled,
    stillKnown: m.decisions.stillKnown,
    moveToStudy: m.decisions.moveToStudy,
    moveToMastered: m.decisions.moveToMastered,
    mute: m.voice.muteToggle,
    unmute: m.voice.unmuteToggle,
    promptPinyin: m.account.promptPinyin,
    packs: m.packs.button,
    unopenedPacks: m.packs.unopenedTitle,
    openedPacks: m.packs.openedTitle,
    cancel: m.packs.cancel,
    emptyTitle: m.empty.studyTitle,
    emptyBody: m.empty.studyBody,
    storageWarning: m.storageWarning,
    summaryEyebrow: m.summary.eyebrow,
    summaryTitle: m.summary.title("study"),
    summaryRestart: m.summary.restart("study"),
    summaryPrimary: plural(m.summary.studyPrimary),
    summarySecondary: plural(m.summary.studySecondary),
    summarySkipped: plural(m.summary.skipped),
    summaryReviewed: plural(m.summary.reviewed),
  };
}

const library = {
  packs: packs.map(libraryPack),
  cards: cards.map(libraryCard),
  strings: localized(strings),
};

// ---- study-rules.json ------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 23, 9);

/** A small seeded generator, so every build asks the rules the same questions. */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runs `answer` with a random source and keeps the numbers it drew, for Swift to replay. */
function withRecordedRandom(seed, answer) {
  const next = seeded(seed);
  const drawn = [];
  const result = answer(() => {
    drawn.push(next());
    return drawn.at(-1);
  });
  return { random: drawn, ...result };
}

function someEntry(unit, random) {
  const known = random() < 0.5;
  const count = (limit) => Math.floor(random() * limit);
  const reviewStage = known ? count(9) : 0;
  const lapses = count(8);
  const streak = count(6);
  return {
    cardId: unit.cardId,
    direction: unit.direction,
    status: known ? "known" : "learning",
    // Whole days make equally overdue units common, which pins down tie-breaking.
    clientUpdatedAt: NOW - count(300) * DAY,
    serverUpdatedAt: null,
    resetAt: 0,
    schemaVersion: 2,
    ...(reviewStage ? { reviewStage } : {}),
    ...(lapses ? { lapses } : {}),
    ...(streak ? { streak } : {}),
  };
}

const noFilters = { query: "", topic: "all", type: "all" };

function sessionCase(seed, studiedShare, openPackCount) {
  const random = seeded(seed);
  const progress = {};
  for (const unit of units) {
    if (random() < studiedShare) progress[unit.key] = someEntry(unit, random);
  }
  const openPackIds = packs.slice(0, openPackCount).map((pack) => pack.id);
  const regular = study.visibleUnits(
    units, "study", progress, noFilters, {}, new Set(openPackIds), packIdByCardId, "en",
  );
  return withRecordedRandom(seed + 1, (draw) => {
    const { queue, reviewKeys } = study.studySessionQueue(regular, units, progress, noFilters, "en", draw, NOW);
    return {
      openPackIds,
      progress,
      now: NOW,
      queue: queue.map((unit) => unit.key),
      reviewKeys: [...reviewKeys].sort(),
    };
  });
}

const entryRandom = seeded(7);
const entries = Array.from({ length: 200 }, (_, index) => someEntry(units[index], entryRandom));
const numbers = (length, from = 0) => Array.from({ length }, (_, index) => from + index);

const rules = {
  units: units.map((unit) => unit.key),
  entries: entries.map((entry) => ({
    entry,
    now: NOW,
    weight: study.difficultyWeight(entry),
    due: study.isReviewDue(entry, NOW),
    stageIfKnown: study.nextReviewStage(entry, "known", NOW),
    stageIfLearning: study.nextReviewStage(entry, "learning", NOW),
    missed: study.nextRecallStats(entry, "missed"),
    recalled: study.nextRecallStats(entry, "recalled"),
    nextTimestamp: study.nextClientTimestamp(entry, NOW),
  })),
  sprinkles: [[0, 0], [0, 25], [1, 3], [3, 3], [4, 1], [17, 9], [80, 40]].map(([regular, reviews]) => ({
    regular: numbers(regular),
    reviews: numbers(reviews, 1000),
    result: study.sprinkleReviews(numbers(regular), numbers(reviews, 1000)),
  })),
  requeues: [[1, 0], [2, 0], [3, 1], [8, 2], [8, 6], [8, 7]].map(([length, index]) => ({
    queue: numbers(length),
    index,
    unit: 99,
    result: study.requeueMissedUnit(numbers(length), index, 99),
  })),
  reshuffles: [[10, 3, 5], [4, 3, 6], [0, 0, 4], [12, 0, 0]].map(([length, index, added], at) =>
    withRecordedRandom(50 + at, (draw) => ({
      queue: numbers(length),
      index,
      additions: numbers(added, 100),
      result: study.reshuffleStudyQueueAfterPackOpening(numbers(length), index, numbers(added, 100), draw),
    })),
  ),
  sessions: [
    sessionCase(100, 0, 1),
    sessionCase(200, 0.05, 2),
    sessionCase(300, 0.5, 6),
    sessionCase(400, 1, packs.length),
  ],
};

const directory = new URL("../mac/Generated/", import.meta.url);
await mkdir(directory, { recursive: true });
await Promise.all([
  writeFile(new URL("library.json", directory), JSON.stringify(library)),
  writeFile(new URL("study-rules.json", directory), JSON.stringify(rules)),
]);
const unaligned = library.cards.filter((card) => card.word.readings === null).map((card) => card.id);
console.log(
  `Mac data: ${cards.length} cards, ${packs.length} packs, ${rules.sessions.length} sessions to reproduce. ` +
    `Pinyin shown on its own line for ${unaligned.length} cards: ${unaligned.join(", ") || "none"}.`,
);

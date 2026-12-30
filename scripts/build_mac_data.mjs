// Writes what the Mac app (mac/) takes from the web app, so neither side is
// maintained twice:
//   mac/Generated/Resources/        what ships in the app:
//     library.json                  cards, packs and interface copy
//     search.json                   the text a search looks at, card by card
//     listening.json                each card as the Listen drills need it
//     Pictures/, Packs/             card pictures and pack scenes as SVG files
//     version.json                  tells newer content from older
//     backend.json                  where accounts and Léi live, or null
//     mastered.wav                  the sound of a card that has been mastered
//   mac/Generated/study-rules.json  the web study rules' own answers, which the
//                                   Swift rules must reproduce (HaolyCoreTests)
// All of it is gitignored and rebuilt by mac/build.sh and the "Mac app" workflow.
//
// With `--publish <directory>`, as `npm run build` runs it, it writes the resources
// into one file for the site instead. Installed apps download that when its version
// is newer than theirs, so new cards do not wait for a new app.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv, runnerImport } from "vite";

import { cardPictureSvg, packColors, packFrontSvg } from "./mac_art.mjs";

const load = async (path) => (await runnerImport(path)).module;
const { loadFlashcards } = await load("./src/data/loadFlashcards.ts");
const { loadCardPackData } = await load("./src/data/loadCardPacks.ts");
const { messages, topicDisplayLabel } = await load("./src/lib/messages.ts");
const { cardPictures } = await load("./src/components/cardPictures.tsx");
const { packArt } = await load("./src/components/packArt.tsx");
const { highlightProperNames } = await load("./src/lib/properNames.ts");
const { PINYIN_SYLLABLES, rubyReadings } = await load("./src/lib/pinyinRuby.ts");
const study = await load("./src/lib/study.ts");
const studySession = await load("./src/lib/studySession.ts");
const listening = await load("./src/lib/listening.ts");
const { listeningMessages } = await load("./src/lib/listeningMessages.ts");
const { spokenTones } = await load("./src/lib/tones.ts");
const { accountMessages } = await load("./src/lib/accountMessages.ts");
const { chatMessages } = await load("./src/lib/chatMessages.ts");
const { studyPromptMessages } = await load("./src/lib/studyPromptMessages.ts");
const { statsMessages } = await load("./src/lib/statsMessages.ts");
const stats = await load("./src/lib/stats.ts");
const studyDays = await load("./src/lib/studyDays.ts");
const { chimeSamples } = await load("./src/lib/chime.ts");
const { reminderMessage } = await load("./worker/src/reminderConfig.ts");
const { chatRequestSchema, chatResponseSchema } = await load("./shared/chat.ts");
const { conversationMessages } = await load("./src/lib/conversation.ts");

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
    topic: card.tema,
    packId: packIdByCardId[card.id],
    hasPicture: Object.hasOwn(cardPictures, card.id),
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
    description: pack.description,
    mark: pack.mark,
    colors: packColors(pack.theme),
    size: localized((locale) => messages[locale].packs.cardCount(unitCount)),
    openedNotice: localized((locale) => messages[locale].packs.openedNotice(pack.title[locale])),
    confirmTitle: localized((locale) => messages[locale].packs.confirmTitle(pack.title[locale])),
    confirmBody: localized((locale) => messages[locale].packs.confirmBody(unitCount)),
    confirmOpen: localized((locale) => messages[locale].packs.confirmOpen(pack.title[locale])),
  };
}

/** The topics in the order the filter lists them. */
function topics(locale) {
  return [...new Set(cards.map((card) => card.tema))]
    .map((id) => ({ id, label: topicDisplayLabel(locale, id) }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}

// Labels that include their own number, such as "3 cards", as templates.
const counted = (label) => ({ one: label(1).replace("1", "{count}"), other: label(2).replace("2", "{count}") });

/** For copy that is no longer shown. Installed apps up to Mac 0.1.3 and Linux 0.1.4 refuse all new content without it. */
const RETIRED = "";

function strings(locale) {
  const m = messages[locale];
  const plural = (label) => ({ one: label(1), other: label(2) });
  return {
    language: m.localeSwitcher.aria,
    views: m.views,
    viewDescriptions: m.viewDescriptions,
    goToStudy: m.nav.goToStudy,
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
    cardMenu: m.card.menu,
    earnedMastery: m.card.earnedMastery,
    reveal: m.session.reveal,
    spaceKey: m.session.spaceKey,
    skip: m.session.skip,
    decisions: m.decisions,
    promptPinyin: m.account.promptPinyin,
    storageWarning: m.storageWarning,
    cancel: m.packs.cancel,
    voice: {
      title: m.voice.title,
      label: m.voice.label,
      systemDefault: m.voice.defaultOption,
      mute: m.voice.muteToggle,
      unmute: m.voice.unmuteToggle,
      empty: m.voice.empty,
    },
    search: { trigger: m.search.trigger, placeholder: m.search.placeholder },
    filters: {
      title: m.filters.sheetTitle,
      topic: m.filters.topicLabel,
      allTopics: m.filters.allTopics,
      topics: topics(locale),
      kind: m.filters.typeLabel,
      allKinds: m.filters.allTypes,
      kinds: m.cardTypes,
      clear: m.filters.clear,
    },
    packs: {
      button: m.packs.button,
      title: m.packs.panelTitle,
      intro: RETIRED,
      unopened: m.packs.unopenedTitle,
      opened: m.packs.openedTitle,
    },
    empty: {
      filtered: m.empty.filteredTitle,
      study: { title: m.empty.studyTitle, body: m.empty.studyBody },
      mastered: { title: m.empty.masteredTitle },
      favorites: { title: m.empty.favoritesTitle, body: m.empty.favoritesBody },
      viewMastered: m.empty.viewMastered,
    },
    summary: {
      eyebrow: m.summary.eyebrow,
      titles: byView(m.summary.title),
      restarts: byView(m.summary.restart),
      keptInStudy: plural(m.summary.studyPrimary),
      movedToMastered: plural(m.summary.studySecondary),
      skipped: plural(m.summary.skipped),
      reviewed: plural(m.summary.reviewed),
      stayedMastered: plural(m.summary.masteredPrimary),
      movedToStudy: plural(m.summary.masteredSecondary),
      practiced: plural(m.summary.favoritesPracticed),
      remaining: counted(m.summary.studyRemaining),
      suggestion: m.summary.suggestionEyebrow,
    },
    reset: {
      button: m.account.resetStudy,
      guestDescription: m.packs.resetDescription(packs[0].title[locale], false),
      accountDescription: m.packs.resetDescription(packs[0].title[locale], true),
      confirm: m.packs.resetConfirm,
      done: m.notices.localResetDone,
    },
    listening: listeningStrings(listeningMessages[locale]),
    stats: statsStrings(m, statsMessages[locale]),
    account: accountStrings(m, accountMessages[locale]),
    chat: { ...chatMessages[locale], intro: RETIRED, emptyProgress: RETIRED, recapNote: RETIRED },
    reminders: reminderStrings(studyPromptMessages[locale].reminders, reminderMessage(locale)),
    help: {
      trigger: m.help.trigger,
      title: m.help.title,
      steps: Object.values(m.help.steps),
      flow: m.help.detailsFlow,
      account: m.help.detailsAccount,
    },
  };
}

function listeningStrings(t) {
  return {
    title: t.title,
    description: RETIRED,
    kinds: t.kinds,
    prompts: t.prompts,
    progressTemplate: t.progress("{index}", "{total}"),
    play: t.play,
    slow: t.slow,
    toneNames: t.toneNames,
    neutralShort: t.neutralShort,
    undo: t.undo,
    correct: t.correct,
    wrong: t.wrong,
    sandhiTemplate: t.sandhi("{spoken}"),
    next: t.next,
    finish: t.finish,
    summaryEyebrow: t.summaryEyebrow,
    summaryTitleTemplate: t.summaryTitle("{index}", "{total}"),
    summaryPerfect: t.summaryPerfect,
    summaryReview: t.summaryReview,
    again: t.again,
    muted: t.muted,
    unmute: t.unmute,
    noVoice: t.noVoice,
    voiceSettings: t.voiceSettings,
    empty: t.empty,
  };
}

function statsStrings(m, t) {
  return {
    title: m.account.stats,
    rangeAria: t.rangeAria,
    ranges: Object.values(t.ranges),
    know: counted(t.know),
    learning: counted(t.learning),
    gainedAll: t.gainedAll,
    gainedAllRestTemplate: t.gainedAllRest("{range}"),
    gained: counted(t.gained),
    gainedAbout: counted(t.gainedAbout),
    gainedRestTemplate: t.gainedRest("{range}"),
    gainedInRangeTemplate: t.gainedInRange("{range}"),
    mastered: t.mastered,
    stillLearning: t.stillLearning,
    curveAria: t.curveAria,
    estimatedTemplate: RETIRED,
    answeredTitle: t.answeredTitle,
    answered: counted(t.answered),
    answeredEmpty: t.answeredEmpty,
    thisWeek: t.thisWeek,
    weekToTemplate: t.weekTo("{day}"),
    rememberedTitle: t.rememberedTitle,
    rememberedUpTemplate: t.rememberedUp("{from}", "{to}"),
    rememberedTemplate: t.remembered("{share}"),
    rememberedEmpty: t.rememberedEmpty,
    packsTitle: t.packsTitle,
    packsFinished: counted(t.packsFinished),
    packsStarted: counted(t.packsStarted),
    packAllTemplate: t.packAll("{total}"),
    packSomeTemplate: t.packSome("{mastered}", "{total}"),
    emptyTitle: t.emptyTitle,
    emptyBody: t.emptyBody,
  };
}

function reminderStrings(t, message) {
  return {
    title: t.dialogTitle,
    off: t.off,
    daily: t.daily,
    weekly: t.weekly,
    time: t.timeLabel,
    messageTitle: message.title,
    messageBody: message.body,
  };
}

function accountStrings(m, t) {
  return {
    ...t,
    title: m.login.title,
    body: m.login.body,
    signInButton: m.account.signIn,
    signOut: m.account.signOut,
    sync: m.sync,
    resetDone: m.notices.accountResetDone,
    resetFailed: m.notices.accountResetFailed,
    signedOut: m.notices.signedOut,
    deleted: m.notices.accountDeleted,
  };
}

function byView(label) {
  return Object.fromEntries(["study", "mastered", "favorites"].map((view) => [view, label(view)]));
}

/** What a drill plays and asks, so that only the web app has to split pinyin into syllables. */
function listeningCard(card) {
  const { hanzi, pinyin, syllables } = listening.listeningItem(card);
  return {
    id: card.id,
    hanzi,
    pinyin,
    syllables: syllables?.map(({ base, tone, joiner }, index) => ({
      base, tone, spoken: spokenTones(syllables)[index], startsWord: joiner === " ",
    })) ?? null,
  };
}

const library = {
  packs: packs.map(libraryPack),
  cards: cards.map(libraryCard),
  strings: localized(strings),
  // For the pinyin of what Léi writes.
  pinyinSyllables: [...PINYIN_SYLLABLES],
};

// ---- study-rules.json ------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 23, 9);
const TODAY = studyDays.localDay(NOW);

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
  const recallDays = known ? [] : ["2026-12-18", "2026-12-21"].slice(count(study.MASTERY_DAYS));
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
    ...(recallDays.length > 0 ? { recallDays } : {}),
  };
}

const noFilters = { query: "", topic: "all", type: "all" };

function sessionCase(seed, studiedShare, openPackCount, filters = noFilters) {
  const random = seeded(seed);
  const progress = {};
  const favorites = {};
  for (const unit of units) {
    if (random() < studiedShare) progress[unit.key] = someEntry(unit, random);
    if (random() < studiedShare / 4) {
      favorites[unit.cardId] = {
        cardId: unit.cardId, favorite: random() < 0.8, clientUpdatedAt: NOW, serverUpdatedAt: null, schemaVersion: 2,
      };
    }
  }
  const openPackIds = packs.slice(0, openPackCount).map((pack) => pack.id);
  const visible = (view) =>
    study.visibleUnits(units, view, progress, filters, favorites, new Set(openPackIds), packIdByCardId, "en");
  return withRecordedRandom(seed + 1, (draw) => {
    const { queue, reviewKeys } = study.studySessionQueue(
      visible("study"), units, progress, filters, "en", draw, NOW,
    );
    return {
      openPackIds,
      filters,
      favorites,
      mastered: visible("mastered").map((unit) => unit.key),
      favorite: visible("favorites").map((unit) => unit.key),
      suggestsPack: study.packOpeningThresholdReached(units, new Set(openPackIds), packIdByCardId, progress),
      progress,
      now: NOW,
      queue: queue.map((unit) => unit.key),
      reviewKeys: [...reviewKeys].sort(),
    };
  });
}

/**
 * A learner doing things at random in one session, also some that the card does not offer,
 * with what the session looks like after each.
 */
function sessionWalk(seed, view, openPackCount, studied) {
  const start = seeded(seed);
  const progress = {};
  const favorites = {};
  const star = (cardId, favorite) => {
    favorites[cardId] = { cardId, favorite, clientUpdatedAt: NOW, serverUpdatedAt: null, schemaVersion: 2 };
  };
  const openPackIds = packs.slice(0, openPackCount).map((pack) => pack.id);
  for (const unit of units) {
    const entry = studied(someEntry(unit, start), openPackIds.includes(packIdByCardId[unit.cardId]), start());
    if (entry) progress[unit.key] = entry;
  }
  for (const card of cards) if (start() < 0.02) star(card.id, true);
  // As it is now: the walk changes these.
  const state = JSON.parse(JSON.stringify({
    schemaVersion: 1, progress, favorites, openPackIds, packsUpdatedAt: NOW, resetAt: 0,
  }));
  const saved = { progress, favorites };
  const act = seeded(seed + 2);
  const pick = (items) => items[Math.floor(act() * items.length)];

  return withRecordedRandom(seed + 1, (draw) => {
    let session = studySession.startSession(
      { view, units, ...saved, openPackIds: new Set(openPackIds), packIdByCardId, filters: noFilters, locale: "en" },
      draw, NOW,
    );
    const actions = {
      reveal() { session = studySession.reveal(session); },
      choose(choice) {
        const answered = studySession.answerCard(session, choice, saved, NOW);
        if (!answered) return;
        const { unit, status, outcome } = answered.answer;
        const { lapses, streak } = study.nextRecallStats(progress[unit.key], outcome);
        const recallDays = status === "learning" ? study.nextRecallDays(progress[unit.key], outcome, TODAY) : [];
        progress[unit.key] = { ...someEntry(unit, () => 0), status, lapses, streak, recallDays };
        session = answered.session;
      },
      skip() { session = studySession.skipCard(session, saved); },
      star() {
        const unit = studySession.currentCard(session, saved)?.unit;
        if (!unit) return;
        star(unit.cardId, !favorites[unit.cardId]?.favorite);
        session = studySession.leaveCardOutsideView(session, saved);
      },
      open(packId) {
        openPackIds.push(packId);
        session = studySession.addUnits(session, units.filter(
          (unit) => packIdByCardId[unit.cardId] === packId && study.unitBelongsToView(unit, "study", progress),
        ), draw);
      },
    };
    const steps = Array.from({ length: 150 }, (_, at) => {
      const closed = packs.find((pack) => !openPackIds.includes(pack.id));
      const action = at % 60 === 59 && closed
        ? `open ${closed.id}`
        : pick([
          ...(session.revealed ? [] : ["reveal", "reveal", "reveal", "reveal", "reveal", "reveal"]),
          "choose missed", "choose missed", "choose primary", "choose secondary", "skip", "star",
        ]);
      const [name, argument] = action.split(" ");
      actions[name](argument);
      const card = studySession.currentCard(session, saved);
      const { index, revealed, completed, tally } = session;
      return {
        action, index, revealed, completed, tally,
        card: card && {
          key: card.unit.key, isReview: card.isReview, isMastered: card.isMastered,
          offersMissed: card.offersMissed, offersSkip: card.offersSkip, primary: card.primary,
        },
      };
    });
    return {
      view, state, now: NOW, steps,
      queue: session.queue.map((unit) => unit.key),
      answers: Object.entries(progress).map(([key, entry]) => ({
        key, status: entry.status, lapses: entry.lapses ?? 0, streak: entry.streak ?? 0,
        recallDays: entry.recallDays ?? [],
      })),
    };
  });
}

function drillCase(seed, kind, locale, openPackCount, seenShare) {
  const random = seeded(seed);
  const openPackIds = packs.slice(0, openPackCount).map((pack) => pack.id);
  const seenCardIds = cards.filter(() => random() < seenShare).map((card) => card.id);
  return withRecordedRandom(seed + 1, (draw) => ({
    kind,
    locale,
    openPackIds,
    seenCardIds,
    rounds: listening
      .buildDrill({
        kind, cards, openPackIds: new Set(openPackIds), packIdByCardId, seenCardIds: new Set(seenCardIds), locale,
        random: draw,
      })
      .map((round) => ({
        cardId: round.item.card.id,
        kind: round.kind,
        ...(round.kind === "tones" ? { spoken: round.spoken } : { options: round.options, answer: round.answer }),
      })),
  }));
}

/** Half a year of made-up answers on two devices, and what every range of the stats screen shows of it. */
function statsCase(seed, studiedShare, dayShare, estimatedWeeks = 0) {
  const random = seeded(seed);
  const count = (limit) => Math.floor(random() * limit);
  const today = "2026-12-23";
  const openPackIds = packs.slice(0, 1 + count(packs.length)).map((pack) => pack.id);
  const progress = {};
  for (const unit of units) if (random() < studiedShare) progress[unit.key] = someEntry(unit, random);
  const days = {};
  const add = (day, source, counts) => {
    days[studyDays.studyDayKey(day, source)] = {
      day, source, answered: 0, missed: 0, recalled: 0, mastered: count(400), learning: count(90),
      clientUpdatedAt: Date.parse(day) + count(DAY), serverUpdatedAt: null, resetAt: 0, schemaVersion: 2, ...counts,
    };
  };
  for (let ago = 0; ago < 200; ago += 1) {
    for (const source of ["firstdevice1", "seconddevice"]) {
      if (random() >= dayShare) continue;
      const [missed, recalled] = [count(6), count(9)];
      add(studyDays.addDays(today, -ago), source, { answered: missed + recalled + count(3), missed, recalled });
    }
  }
  for (let week = 1; week <= estimatedWeeks; week += 1) {
    add(studyDays.addDays(today, -7 * week - 2), studyDays.ESTIMATE_SOURCE, {});
  }
  const input = { progress, studyDays: days, today, now: NOW };
  return {
    ...input,
    openPackIds,
    firstRange: stats.firstRange(input),
    ranges: stats.STATS_RANGES.map((range) => ({ range, ...stats.studyStats(input, range) })),
    packs: stats.packStats(units, packs.map((pack) => pack.id), packIdByCardId, new Set(openPackIds), progress),
  };
}

/** A learner's first recorded answers, with what they studied before there were records. */
function studyDaysCase(seed, studiedShare) {
  const random = seeded(seed);
  const before = {};
  for (const unit of units) if (random() < studiedShare) before[unit.key] = someEntry(unit, random);
  const context = { source: "firstdevice1", today: "2026-12-23", now: NOW, resetAt: 5 };
  let days = {};
  const steps = ["recalled", "missed", undefined].map((outcome, index) => {
    const unit = units[index];
    const after = { ...before, [unit.key]: { ...someEntry(unit, random), clientUpdatedAt: NOW } };
    const changed = studyDays.recordAnswer(days, { ...context, before, after, outcome });
    days = { ...days, ...changed };
    return { outcome: outcome ?? null, after, changed };
  });
  return { ...context, before, steps };
}

const entryRandom = seeded(7);
const entries = Array.from({ length: 200 }, (_, index) => someEntry(units[index], entryRandom));
const numbers = (length, from = 0) => Array.from({ length }, (_, index) => from + index);

/** A saved conversation with the request the web app sends for it, as the Worker accepts it. */
function chatCase() {
  const line = {
    kind: "conversation", chinese: "你好！你叫什么名字？", pinyin: "Nǐ hǎo! Nǐ jiào shénme míngzi?",
    meaning: "Hi! What's your name?", feedback: "", hint: "我叫…",
    naturalness: { level: "mostly_natural", explanation: "Clear.", betterChinese: "你好！" },
    practicedCardIds: ["FC001"],
  };
  const explanation = {
    kind: "explanation", explanation: "It asks for your name.", naturalness: null, practicedCardIds: [],
  };
  const response = (reply) => chatResponseSchema.parse({ model: "m", reply, targetCardIds: [], remaining: 7 });
  const turns = Array.from({ length: 12 }, (_, index) => ({
    user: index % 2 ? "嗨".repeat(1500) : `Message ${index}`, reply: index % 3 ? line : explanation,
  }));
  const session = { id: "8bc15f3a-879b-4cce-80ec-ec29c07ca8c7", topic: "comida", turns };
  const message = "我叫 Jan。";
  return {
    session,
    message,
    responses: [line, explanation].map(response),
    request: chatRequestSchema.parse({
      sessionId: session.id,
      locale: "en",
      supportsExplanations: true,
      topic: session.topic,
      progress: [{ cardId: "FC001", direction: "hanzi-meaning", status: "learning" }],
      messages: conversationMessages(turns, message),
    }),
  };
}

const rules = {
  chat: chatCase(),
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
    today: TODAY,
    recallDays: study.nextRecallDays(entry, "recalled", TODAY),
    earnsMastery: study.earnsMastery(entry, TODAY),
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
    sessionCase(500, 0.5, packs.length, { query: "", topic: "comida", type: "all" }),
    sessionCase(600, 0.5, packs.length, { query: "ni", topic: "all", type: "palabra" }),
  ],
  walks: [
    sessionWalk(900, "study", 1, () => null),
    sessionWalk(910, "study", 2, (entry, _, chance) => (chance < 0.3 ? entry : null)),
    // Nothing but reviews, so the session ends and an opened pack takes it up again.
    sessionWalk(920, "study", 1, (entry, isOpen) => (isOpen ? { ...entry, status: "known" } : null)),
    sessionWalk(930, "mastered", 1, (entry, _, chance) => (chance < 0.1 ? entry : null)),
    sessionWalk(940, "favorites", 3, (entry, _, chance) => (chance < 0.5 ? entry : null)),
  ],
  drills: listening.DRILL_KINDS.flatMap((kind, index) => [
    drillCase(700 + index, kind, "es", 1, 0),
    drillCase(710 + index, kind, "en", 6, 0.05),
    drillCase(720 + index, kind, "es", packs.length, 0.5),
  ]),
  readings: [
    ...cards.map((card) => [card.ejemplo_hanzi, card.ejemplo_pinyin]),
    ["你在哪儿？", "Nǐ zài nǎr?"],
    ["我们去西安玩儿吧！", "Wǒmen qù Xī'ān wánr ba!"],
    ["Jan 是我的朋友。", "Jan shì wǒ de péngyou."],
    ["女儿很高兴", "nǚ'ér hěn gāoxìng"],
    ["你好吗", "nǐ hǎo"],
    ["你好", "nǐ hǎo ma"],
    ["你好", "hello there"],
  ].map(([hanzi, pinyin]) => ({ hanzi, pinyin, readings: rubyReadings(hanzi, pinyin) })),
  thresholds: [0.7, 0.79, 0.8, 0.9].map((share) => {
    const open = units.filter((unit) => packIdByCardId[unit.cardId] === packs[0].id);
    const known = open.slice(0, Math.ceil(open.length * share)).map((unit) => unit.key);
    return {
      known,
      suggestsPack: study.packOpeningThresholdReached(
        units, new Set([packs[0].id]), packIdByCardId, Object.fromEntries(known.map((key) => [key, { status: "known" }])),
      ),
    };
  }),
  stats: [
    statsCase(800, 0, 0),
    statsCase(810, 0.3, 0),
    statsCase(820, 0.6, 0.02, 8),
    statsCase(830, 0.6, 0.3),
    statsCase(840, 1, 0.9, 30),
  ],
  studyDays: [studyDaysCase(850, 0), studyDaysCase(860, 0.4)],
  axisTicks: [0, 5, 7, 23, 50, 51, 99, 436, 1246].map((highest) => ({ highest, ticks: stats.axisTicks(highest) })),
  searches: locales.flatMap((locale) =>
    ["", "ni", "NǏ hǎo", "你", "  Adiós ", "animales", "animals", "concept", "ü", "zzz"].map((query) => ({
      locale,
      query,
      cards: cards.filter((card) => study.matchesFilters(card, { ...noFilters, query }, locale)).map((card) => card.id),
    })),
  ),
};

const resources = {
  "library.json": JSON.stringify(library),
  "search.json": JSON.stringify(localized((locale) => cards.map((card) => study.searchText(card, locale)))),
  "listening.json": JSON.stringify(cards.filter((card) => card.tipo !== "concepto").map(listeningCard)),
  ...Object.fromEntries(Object.entries(cardPictures).map(([id, picture]) => [`Pictures/${id}.svg`, cardPictureSvg(picture)])),
  ...Object.fromEntries(packs.map((pack) => [`Packs/${pack.id}.svg`, packFrontSvg(packArt[pack.id], pack.theme)])),
};
const version = JSON.stringify({
  committedAt: Number(execFileSync("git", ["log", "-1", "--format=%ct"], { encoding: "utf8" })),
  sha256: createHash("sha256").update(JSON.stringify(resources)).digest("hex"),
});

async function write(directory, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), content);
  }
}

/**
 * The servers this build talks to, from the same public settings as the website. A build
 * without them has no accounts and no Léi. Not part of the content that is updated later.
 */
function backend() {
  const env = loadEnv("production", process.cwd(), "PUBLIC_");
  if (!env.PUBLIC_FIREBASE_API_KEY || !env.PUBLIC_FIREBASE_PROJECT_ID) return null;
  return {
    apiKey: env.PUBLIC_FIREBASE_API_KEY,
    projectId: env.PUBLIC_FIREBASE_PROJECT_ID,
    chatURL: (env.PUBLIC_CHAT_ENABLED === "true" && env.PUBLIC_CHAT_API_URL) || null,
    remindersURL: env.PUBLIC_REMINDERS_API_URL || null,
    googleClientId: env.PUBLIC_MAC_GOOGLE_CLIENT_ID || null,
  };
}

/** The sound the web app makes, as the simplest file that everything plays: 16-bit mono. */
function chimeFile() {
  const samplesPerSecond = 16_000;
  const samples = Int16Array.from(chimeSamples(samplesPerSecond), (sample) => Math.round(sample * 32_767));
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(samplesPerSecond, 24);
  header.writeUInt32LE(samplesPerSecond * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]);
}

const publishTo = process.argv[2] === "--publish" ? process.argv[3] : null;
if (publishTo) {
  await write(publishTo, { "content.json": JSON.stringify(resources), "version.json": version });
} else {
  const generated = fileURLToPath(new URL("../mac/Generated/", import.meta.url));
  // A picture removed on the web must not stay in the app.
  await rm(generated, { recursive: true, force: true });
  await write(join(generated, "Resources"), {
    ...resources, "version.json": version, "backend.json": JSON.stringify(backend()), "mastered.wav": chimeFile(),
  });
  await write(generated, { "study-rules.json": JSON.stringify(rules) });
}
const unaligned = library.cards.filter((card) => card.word.readings === null).map((card) => card.id);
console.log(
  `Mac data: ${cards.length} cards, ${packs.length} packs, ${rules.sessions.length + rules.walks.length} sessions to reproduce. ` +
    `Pinyin shown on its own line for ${unaligned.length} cards: ${unaligned.join(", ") || "none"}.`,
);

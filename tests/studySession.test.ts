import {
  addUnits,
  answerCard,
  currentCard,
  leaveCardOutsideView,
  reveal,
  skipCard,
  startSession,
  type Choice,
  type StudySession,
} from "../src/lib/studySession";
import { createStudyUnits, nextRecallDays, nextRecallStats } from "../src/lib/study";
import { localDay } from "../src/lib/studyDays";
import type { FavoriteMap, Flashcard, ProgressMap, ProgressStatus, StudyView } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 23, 9);
const cards = Array.from({ length: 6 }, (_, index) => ({
  id: `FC00${index + 1}`, tipo: "palabra", tema: "saludos", hanzi: `字${index}`,
}) as Flashcard);
const units = createStudyUnits(cards);
const packIdByCardId = Object.fromEntries(cards.map((card, index) => [card.id, index < 4 ? "CP001" : "CP002"]));
/** The units of the second pack. */
const secondPack = units.filter((unit) => packIdByCardId[unit.cardId] === "CP002");

/** A learner with the first pack open: eight units. */
class Learner {
  progress: ProgressMap = {};
  favorites: FavoriteMap = {};
  session!: StudySession;

  start(view: StudyView = "study") {
    this.session = startSession({
      view, units, progress: this.progress, favorites: this.favorites, openPackIds: new Set(["CP001"]),
      packIdByCardId, filters: { query: "", topic: "all", type: "all" }, locale: "es",
    }, () => 0.5, NOW);
    return this;
  }
  knows(status: ProgressStatus, count: number, daysAgo = 0) {
    for (const unit of units.slice(0, count)) this.save(unit.key, status, NOW - daysAgo * DAY);
    return this;
  }
  stars(...cardIds: string[]) {
    this.favorites = Object.fromEntries(cardIds.map((cardId) => [
      cardId, { cardId, favorite: true, clientUpdatedAt: NOW, serverUpdatedAt: null, schemaVersion: 2 },
    ]));
    return this;
  }
  save(key: string, status: ProgressStatus, clientUpdatedAt = NOW, outcome?: "missed" | "recalled") {
    const unit = units.find((candidate) => candidate.key === key)!;
    this.progress = {
      ...this.progress,
      [key]: {
        cardId: unit.cardId, direction: unit.direction, status, clientUpdatedAt, serverUpdatedAt: null, schemaVersion: 2,
        ...nextRecallStats(this.progress[key], outcome),
        recallDays: nextRecallDays(this.progress[key], outcome, localDay(clientUpdatedAt)),
      },
    };
  }
  get card() { return currentCard(this.session, this); }
  get key() { return this.card?.unit.key; }
  answer(choice: Choice, now = NOW) {
    const answered = answerCard(reveal(this.session), choice, this, now);
    if (!answered) return null;
    const { unit, status, outcome } = answered.answer;
    this.save(unit.key, status, now, outcome);
    this.session = answered.session;
    return answered.answer;
  }
}

describe("a Study session", () => {
  it("starts with the unseen cards of the open packs, answers hidden", () => {
    const { session, card } = new Learner().start();
    expect(session.queue).toHaveLength(8);
    expect(session).toMatchObject({ index: 0, revealed: false, completed: false });
    expect(card).toMatchObject({ isReview: false, isMastered: false, offersMissed: true, offersSkip: true, primary: "recalled" });
  });

  it("takes no answer before it is shown", () => {
    const learner = new Learner().start();
    expect(answerCard(learner.session, "primary", learner)).toBeNull();
  });

  it("lets the learner say that they know a card before its answer, which is no recall", () => {
    const learner = new Learner().start();
    const known = answerCard(learner.session, "secondary", learner);
    expect(known?.answer).toMatchObject({ status: "known", outcome: undefined, earnedMastery: false });
    expect(known?.session).toMatchObject({ index: 1, tally: { secondary: 1 } });
    // Taking a mastered card back is an answer, so that one waits.
    const mastered = new Learner().knows("known", 1).start("mastered");
    expect(answerCard(mastered.session, "secondary", mastered)).toBeNull();
  });

  it("keeps a recalled card in Study and moves a mastered one out", () => {
    const learner = new Learner().start();
    expect(learner.answer("primary")).toMatchObject({ status: "learning", outcome: "recalled" });
    expect(learner.answer("secondary")).toMatchObject({ status: "known", outcome: "recalled" });
    expect(learner.session).toMatchObject({ index: 2, revealed: false, tally: { primary: 1, secondary: 1, skipped: 0, reviewed: 0 } });
  });

  it("brings a missed card back after three others, at most twice", () => {
    const learner = new Learner().start();
    const missed = learner.key;
    for (const appearance of [1, 2, 3]) {
      expect(learner.key).toBe(missed);
      expect(learner.answer("missed")).toMatchObject({ status: "learning", outcome: "missed" });
      if (appearance < 3) for (let other = 0; other < 3; other += 1) learner.answer("primary");
    }
    expect(learner.session.queue.slice(learner.session.index).map((unit) => unit.key)).not.toContain(missed);
  });

  it("passes over the repeat of a card that was mastered in the meantime", () => {
    const learner = new Learner().start();
    const missed = learner.key!;
    learner.answer("missed");
    learner.save(missed, "known");
    for (let other = 0; other < 3; other += 1) learner.answer("primary");
    expect(learner.session.index).toBe(5);
    expect(learner.key).not.toBe(missed);
  });

  it("ends when every card was skipped, without an answer to save", () => {
    const learner = new Learner().start();
    for (let skipped = 0; skipped < 8; skipped += 1) learner.session = skipCard(learner.session, learner);
    expect(learner.session).toMatchObject({ completed: true, tally: { skipped: 8 } });
    expect(learner.card).toBeNull();
    expect(reveal(learner.session)).toBe(learner.session);
  });
});

describe("earning mastery", () => {
  /** Answers the first unit once per given day, each in a session of its own. */
  const answerOn = (answers: Array<[day: number, choice: Choice]>) => {
    const learner = new Learner();
    const [unit] = units;
    return answers.map(([day, choice]) => {
      learner.start();
      learner.session = { ...learner.session, queue: [unit, ...learner.session.queue.filter((other) => other !== unit)] };
      return learner.answer(choice, NOW + day * DAY)!;
    });
  };

  it("takes a recall on three different days, however far apart", () => {
    const answers = answerOn([[0, "primary"], [1, "primary"], [9, "primary"]]);
    expect(answers.map(({ status, earnedMastery }) => [status, earnedMastery])).toEqual([
      ["learning", false], ["learning", false], ["known", true],
    ]);
  });

  it("counts a day once", () => {
    const answers = answerOn([[0, "primary"], [0, "primary"], [0, "primary"], [1, "primary"], [1, "primary"]]);
    expect(answers.some(({ earnedMastery }) => earnedMastery)).toBe(false);
  });

  it("starts over after a miss", () => {
    const answers = answerOn([[0, "primary"], [1, "primary"], [2, "missed"], [2, "primary"], [3, "primary"], [4, "primary"]]);
    expect(answers.map(({ earnedMastery }) => earnedMastery)).toEqual([false, false, false, false, false, true]);
  });

  it("counts among the cards moved to Mastered", () => {
    const learner = new Learner();
    const [unit] = units;
    learner.save(unit.key, "learning", NOW - 2 * DAY, "recalled");
    learner.save(unit.key, "learning", NOW - DAY, "recalled");
    learner.start();
    while (learner.key !== unit.key) learner.session = skipCard(learner.session, learner);
    learner.answer("primary");
    expect(learner.session.tally).toMatchObject({ primary: 0, secondary: 1 });
  });

  it("does not come from leafing through favorites", () => {
    const learner = new Learner().stars("FC001");
    for (const { key } of units.slice(0, 2)) {
      learner.save(key, "learning", NOW - 2 * DAY, "recalled");
      learner.save(key, "learning", NOW - DAY, "recalled");
    }
    learner.start("favorites");
    expect(learner.answer("primary")).toMatchObject({ status: "learning", earnedMastery: false });
  });
});

describe("a Spaced Review in Study", () => {
  /** One mastered unit that is due after four others, with three more behind it. */
  const atReview = () => {
    const learner = new Learner().knows("known", 1, 30).start();
    for (let other = 0; other < 4; other += 1) learner.answer("primary");
    expect(learner.card).toMatchObject({ isReview: true, isMastered: true, offersMissed: false, primary: "stillKnown" });
    return learner;
  };

  it("stays mastered when still known, and is counted apart", () => {
    const learner = atReview();
    expect(learner.answer("primary")).toMatchObject({ status: "known", outcome: "recalled" });
    expect(learner.session.tally).toEqual({ primary: 4, secondary: 0, skipped: 0, reviewed: 1 });
  });

  it("becomes an ordinary Study card when forgotten, and comes back as one", () => {
    const learner = atReview();
    const review = learner.key;
    expect(learner.answer("secondary")).toMatchObject({ status: "learning", outcome: "missed" });
    expect(learner.session.tally).toEqual({ primary: 5, secondary: 0, skipped: 0, reviewed: 0 });
    for (let other = 0; other < 3; other += 1) learner.answer("primary");
    expect(learner.key).toBe(review);
    expect(learner.card).toMatchObject({ isReview: false, offersMissed: true, primary: "recalled" });
  });

  it("has no answer for a miss, which would skip the question it asks", () => {
    expect(atReview().answer("missed")).toBeNull();
  });
});

describe("a session of Mastered or Favorites", () => {
  it("keeps a mastered card or sends it back to Study", () => {
    const learner = new Learner().knows("known", 3).start("mastered");
    expect(learner.card).toMatchObject({ isMastered: true, offersMissed: false, offersSkip: false, primary: "continue" });
    expect(learner.answer("primary")).toMatchObject({ status: "known", outcome: "recalled" });
    expect(learner.answer("secondary")).toMatchObject({ status: "learning", outcome: "missed" });
    expect(learner.session.queue).toHaveLength(3);
    expect(skipCard(learner.session, learner)).toBe(learner.session);
  });

  it("leaves a favorite's status alone and does not rate it", () => {
    const learner = new Learner().stars("FC001").knows("known", 1).start("favorites");
    const status = learner.card!.isMastered ? "known" : "learning";
    expect(learner.answer("primary")).toMatchObject({ status, outcome: undefined });
  });

  it("moves on when a star is taken away, and empties with the last one", () => {
    const learner = new Learner().stars("FC001", "FC002").start("favorites");
    expect(leaveCardOutsideView(learner.session, learner)).toBe(learner.session);
    const first = learner.card!.unit.cardId;
    const second = first === "FC001" ? "FC002" : "FC001";
    learner.stars(second);
    learner.session = leaveCardOutsideView(learner.session, learner);
    expect(learner.card!.unit.cardId).toBe(second);
    learner.stars();
    expect(leaveCardOutsideView(learner.session, learner)).toMatchObject({ queue: [], completed: false });
  });
});

describe("opening a pack during a session", () => {
  it("mixes its cards into those ahead and keeps the current one, shown or not", () => {
    const learner = new Learner().start();
    learner.answer("primary");
    const before = reveal(learner.session);
    const after = addUnits(before, secondPack, () => 0.5);
    expect(after).toMatchObject({ index: 1, revealed: true });
    expect(after.queue.slice(0, 2)).toEqual(before.queue.slice(0, 2));
    expect(after.queue).toHaveLength(12);
    expect(addUnits(after, secondPack)).toBe(after);
  });

  it("goes on with a completed session at the first new card", () => {
    const learner = new Learner().start();
    for (let answered = 0; answered < 8; answered += 1) learner.answer("primary");
    expect(learner.session.completed).toBe(true);
    const resumed = addUnits(learner.session, secondPack, () => 0.5);
    expect(resumed).toMatchObject({ index: 8, completed: false, revealed: false, tally: { primary: 8 } });
    expect(secondPack).toContain(resumed.queue[8]);
  });

  it("changes nothing in the other views", () => {
    const { session } = new Learner().knows("known", 2).start("mastered");
    expect(addUnits(session, secondPack)).toBe(session);
  });
});

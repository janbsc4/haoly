import {
  MAX_REVIEWS_PER_SESSION,
  MAX_REVIEW_STAGE,
  REVIEW_INTERVAL_DAYS,
  REVIEW_SPACING,
  createStudyUnits,
  dueReviewUnits,
  isReviewDue,
  nextReviewStage,
  reviewDueAt,
  sprinkleReviews,
  studySessionQueue,
  unitKey,
} from "../src/lib/study";
import type { Flashcard, ProgressEntry, ProgressMap } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;
const NO_FILTERS = { query: "", topic: "all", type: "all" as const };

function known(cardId: string, daysAgo: number, reviewStage?: number): ProgressEntry {
  return {
    cardId,
    direction: "hanzi-meaning",
    status: "known",
    clientUpdatedAt: NOW - daysAgo * DAY,
    serverUpdatedAt: null,
    resetAt: 0,
    schemaVersion: 2,
    ...(reviewStage === undefined ? {} : { reviewStage }),
  };
}

function card(id: string): Flashcard {
  return {
    id, tipo: "palabra", tema: "saludos", hanzi: "你好", pinyin: "nǐ hǎo",
    espanol: "hola", explicacion: "", ejemplo_hanzi: "", ejemplo_pinyin: "",
    ejemplo_espanol: "", pagina: "", etiquetas: "", nombres_propios: "",
    ingles: "hello", explicacion_ingles: "", ejemplo_ingles: "", etiquetas_ingles: "",
  };
}

describe("spaced review schedule", () => {
  it("makes a freshly mastered unit due after the first interval", () => {
    const entry = known("FC001", 0);
    expect(reviewDueAt(entry)).toBe(NOW + REVIEW_INTERVAL_DAYS[0] * DAY);
    expect(isReviewDue(entry, NOW)).toBe(false);
    expect(isReviewDue(entry, NOW + REVIEW_INTERVAL_DAYS[0] * DAY)).toBe(true);
  });

  it("treats mastery saved before reviews existed as stage 0", () => {
    expect(isReviewDue(known("FC001", REVIEW_INTERVAL_DAYS[0]), NOW)).toBe(true);
  });

  it("stretches the interval with each stage and caps at the last rung", () => {
    expect(isReviewDue(known("FC001", 10, 2), NOW)).toBe(false);
    expect(isReviewDue(known("FC001", 14, 2), NOW)).toBe(true);
    const capped = REVIEW_INTERVAL_DAYS[MAX_REVIEW_STAGE];
    expect(isReviewDue(known("FC001", capped - 1, 99), NOW)).toBe(false);
    expect(isReviewDue(known("FC001", capped, 99), NOW)).toBe(true);
  });

  it("never schedules learning units", () => {
    expect(isReviewDue({ ...known("FC001", 500), status: "learning" }, NOW)).toBe(false);
    expect(isReviewDue(undefined, NOW)).toBe(false);
  });

  it("climbs a rung only when a due unit is confirmed known", () => {
    expect(nextReviewStage(known("FC001", 3, 0), "known", NOW)).toBe(1);
    expect(nextReviewStage(known("FC001", 1, 0), "known", NOW)).toBe(0);
    expect(nextReviewStage(known("FC001", 500, MAX_REVIEW_STAGE), "known", NOW)).toBe(
      MAX_REVIEW_STAGE,
    );
  });

  it("restarts the ladder when a unit is mastered from Study or sent back", () => {
    expect(nextReviewStage(undefined, "known", NOW)).toBe(0);
    expect(nextReviewStage({ ...known("FC001", 9), status: "learning" }, "known", NOW)).toBe(0);
    expect(nextReviewStage(known("FC001", 100, 3), "learning", NOW)).toBe(0);
  });
});

describe("due review units", () => {
  const units = createStudyUnits([card("FC001"), card("FC002"), card("FC003")]);

  it("lists only due mastered units, most overdue relative to their interval first", () => {
    const progress: ProgressMap = {
      [unitKey("FC001", "hanzi-meaning")]: known("FC001", 4),
      [unitKey("FC002", "hanzi-meaning")]: known("FC002", 20, 1),
      [unitKey("FC003", "hanzi-meaning")]: known("FC003", 1),
    };
    expect(
      dueReviewUnits(units, progress, NO_FILTERS, "es", NOW).map((unit) => unit.key),
    ).toEqual([unitKey("FC002", "hanzi-meaning"), unitKey("FC001", "hanzi-meaning")]);
  });

  it("respects the active search", () => {
    const progress: ProgressMap = {
      [unitKey("FC001", "hanzi-meaning")]: known("FC001", 4),
    };
    expect(
      dueReviewUnits(units, progress, { ...NO_FILTERS, query: "zzz" }, "es", NOW),
    ).toEqual([]);
  });
});

describe("sprinkling reviews into Study", () => {
  const regular = Array.from({ length: 10 }, (_, index) => `r${index}`);
  const reviews = Array.from({ length: 20 }, (_, index) => `v${index}`);

  it("places one review after every few regular cards", () => {
    const queue = sprinkleReviews(regular, reviews);
    expect(queue).toEqual(["r0", "r1", "r2", "r3", "v0", "r4", "r5", "r6", "r7", "v1", "r8", "r9"]);
    expect(queue.filter((item) => item.startsWith("v"))).toHaveLength(
      Math.floor(regular.length / REVIEW_SPACING),
    );
  });

  it("still offers one review in a short session", () => {
    expect(sprinkleReviews(["r0", "r1"], reviews)).toEqual(["r0", "r1", "v0"]);
  });

  it("fills an otherwise empty Study session with a capped batch of reviews", () => {
    expect(sprinkleReviews([], reviews)).toHaveLength(MAX_REVIEWS_PER_SESSION);
  });

  it("leaves the queue unchanged when nothing is due", () => {
    expect(sprinkleReviews(regular, [])).toEqual(regular);
  });

  it("reports which queued units are reviews", () => {
    const units = createStudyUnits([card("FC001"), card("FC002")]);
    const progress: ProgressMap = {
      [unitKey("FC002", "meaning-hanzi")]: { ...known("FC002", 5), direction: "meaning-hanzi" },
    };
    const regularUnits = units.filter((unit) => unit.cardId === "FC001");
    const session = studySessionQueue(regularUnits, units, progress, NO_FILTERS, "es", () => 0, NOW);
    expect(session.queue).toHaveLength(3);
    expect([...session.reviewKeys]).toEqual([unitKey("FC002", "meaning-hanzi")]);
  });
});

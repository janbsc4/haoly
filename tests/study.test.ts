import { loadFlashcards } from "../src/data/loadFlashcards";
import {
  canonicalProgressForCards,
  createStudyUnits,
  matchesFilters,
  mergeCloudEntries,
  mergeLocalEntries,
  mergePackStates,
  mergeGuestOpenPacks,
  mergePackStatesWithGuest,
  nextClientTimestamp,
  inferOpenPacksForPackStateMigration,
  packOpeningThresholdReached,
  entriesAtResetBoundary,
  entriesSinceReset,
  entriesWithResetBoundary,
  progressForStudyUnits,
  reshuffleStudyQueueAfterPackOpening,
  shuffle,
  unitBelongsToView,
  unitKey,
  visibleUnits,
} from "../src/lib/study";
import type {
  FavoriteEntry,
  FavoriteMap,
  CardPackState,
  ProgressEntry,
  ProgressMap,
} from "../src/types";

function entry(timestamp: number, status: "learning" | "known" = "learning"): ProgressEntry {
  return {
    cardId: "FC001",
    direction: "hanzi-es",
    status,
    clientUpdatedAt: timestamp,
    serverUpdatedAt: null,
    schemaVersion: 1,
  };
}

function favoriteEntry(timestamp: number, favorite = true): FavoriteEntry {
  return {
    cardId: "FC001",
    favorite,
    clientUpdatedAt: timestamp,
    serverUpdatedAt: null,
    schemaVersion: 1,
  };
}

describe("study domain", () => {
  const cards = loadFlashcards();

  it("creates two units for language cards and one concept unit for concepts", () => {
    const units = createStudyUnits(cards);
    expect(units).toHaveLength(1248);
    expect(units.slice(0, 2).map((unit) => unit.direction)).toEqual([
      "hanzi-meaning",
      "meaning-hanzi",
    ]);
    const concept = cards.find((card) => card.tipo === "concepto")!;
    expect(units.filter((unit) => unit.cardId === concept.id)).toMatchObject([
      { direction: "concept" },
    ]);
  });

  it("normalizes both legacy concept directions and resolves conflicts deterministically", () => {
    const concept = cards.find((card) => card.tipo === "concepto")!;
    const canonicalKey = unitKey(concept.id, "concept");
    const hanziLegacy: ProgressEntry = {
      ...entry(20, "known"),
      cardId: concept.id,
      direction: "hanzi-es",
    };
    const meaningLegacy: ProgressEntry = {
      ...entry(20, "learning"),
      cardId: concept.id,
      direction: "es-hanzi",
    };

    for (const legacy of [hanziLegacy, meaningLegacy]) {
      const normalized = canonicalProgressForCards([concept], {
        [unitKey(concept.id, legacy.direction)]: legacy,
      });
      expect(normalized[canonicalKey]).toMatchObject({
        cardId: concept.id,
        direction: "concept",
        status: legacy.status,
        clientUpdatedAt: 20,
      });
    }

    const tiedLegacy = canonicalProgressForCards([concept], {
      [unitKey(concept.id, "hanzi-es")]: hanziLegacy,
      [unitKey(concept.id, "es-hanzi")]: meaningLegacy,
    });
    expect(tiedLegacy[canonicalKey].status).toBe("learning");

    const canonical: ProgressEntry = {
      ...entry(20, "known"),
      cardId: concept.id,
      direction: "concept",
    };
    expect(
      canonicalProgressForCards([concept], {
        [unitKey(concept.id, "es-hanzi")]: meaningLegacy,
        [canonicalKey]: canonical,
      })[canonicalKey],
    ).toEqual(canonical);

    const newerLegacy = { ...meaningLegacy, clientUpdatedAt: 21 };
    expect(
      canonicalProgressForCards([concept], {
        [canonicalKey]: canonical,
        [unitKey(concept.id, "es-hanzi")]: newerLegacy,
      })[canonicalKey],
    ).toMatchObject({ direction: "concept", status: "learning", clientUpdatedAt: 21 });
  });

  it("normalizes legacy directions for ordinary cards", () => {
    const ordinary = cards.find((card) => card.tipo !== "concepto")!;
    const source: ProgressMap = {
      [unitKey(ordinary.id, "hanzi-es")]: {
        ...entry(5, "learning"),
        cardId: ordinary.id,
        direction: "hanzi-es",
      },
      [unitKey(ordinary.id, "es-hanzi")]: {
        ...entry(6, "known"),
        cardId: ordinary.id,
        direction: "es-hanzi",
      },
    };
    const normalized = progressForStudyUnits([ordinary], source);
    expect(normalized[unitKey(ordinary.id, "hanzi-meaning")]).toMatchObject({
      cardId: ordinary.id,
      direction: "hanzi-meaning",
      status: "learning",
    });
    expect(normalized[unitKey(ordinary.id, "meaning-hanzi")]).toMatchObject({
      cardId: ordinary.id,
      direction: "meaning-hanzi",
      status: "known",
    });

    const newerNeutral: ProgressEntry = {
      ...entry(7, "known"),
      cardId: ordinary.id,
      direction: "hanzi-meaning",
    };
    expect(
      canonicalProgressForCards([ordinary], {
        ...source,
        [unitKey(ordinary.id, "hanzi-meaning")]: newerNeutral,
      })[unitKey(ordinary.id, "hanzi-meaning")],
    ).toEqual(newerNeutral);

    const newerLegacy = {
      ...source[unitKey(ordinary.id, "es-hanzi")],
      clientUpdatedAt: 8,
      status: "learning" as const,
    };
    expect(
      canonicalProgressForCards([ordinary], {
        [unitKey(ordinary.id, "meaning-hanzi")]: {
          ...newerNeutral,
          direction: "meaning-hanzi",
        },
        [unitKey(ordinary.id, "es-hanzi")]: newerLegacy,
      })[unitKey(ordinary.id, "meaning-hanzi")],
    ).toMatchObject({
      direction: "meaning-hanzi",
      status: "learning",
      clientUpdatedAt: 8,
    });
  });

  it("searches pinyin without requiring tone marks", () => {
    expect(
      matchesFilters(cards[1], { query: "ni", topic: "all", type: "all" }, "es"),
    ).toBe(true);
    expect(
      matchesFilters(cards[1], { query: "como te llamas", topic: "all", type: "all" }, "es"),
    ).toBe(true);
  });

  it("filters by topic and type", () => {
    expect(
      matchesFilters(cards[0], { query: "", topic: "pronombres", type: "palabra" }, "es"),
    ).toBe(true);
    expect(
      matchesFilters(cards[0], { query: "", topic: "saludos", type: "palabra" }, "es"),
    ).toBe(false);
  });

  it("searches hidden tags only in the active locale", () => {
    const card = cards.find((candidate) => candidate.id === "FC134")!;
    const spanishTags = card.etiquetas.split(";");
    const englishTags = card.etiquetas_ingles.split(";");
    const spanishOnlyTag = spanishTags.find((tag) => !englishTags.includes(tag))!;
    const englishOnlyTag = englishTags.find((tag) => !spanishTags.includes(tag))!;

    expect(
      matchesFilters(card, { query: spanishOnlyTag, topic: "all", type: "all" }, "es"),
    ).toBe(true);
    expect(
      matchesFilters(card, { query: spanishOnlyTag, topic: "all", type: "all" }, "en"),
    ).toBe(false);
    expect(
      matchesFilters(card, { query: englishOnlyTag, topic: "all", type: "all" }, "en"),
    ).toBe(true);
    expect(
      matchesFilters(card, { query: englishOnlyTag, topic: "all", type: "all" }, "es"),
    ).toBe(false);
  });

  it("shuffles without adding or removing units", () => {
    const result = shuffle([1, 2, 3, 4], () => 0);
    expect(result).toEqual([2, 3, 4, 1]);
    expect(new Set(result)).toEqual(new Set([1, 2, 3, 4]));
  });

  it("reshuffles the remaining Study queue with units from an opened pack", () => {
    const result = reshuffleStudyQueueAfterPackOpening(
      ["handled", "current", "old-1", "old-2"],
      1,
      ["new-1", "new-2"],
      () => 0,
    );

    expect(result).toEqual([
      "handled",
      "current",
      "old-2",
      "new-1",
      "new-2",
      "old-1",
    ]);
    expect(new Set(result)).toEqual(
      new Set(["handled", "current", "old-1", "old-2", "new-1", "new-2"]),
    );
  });

  it("tracks the two directions independently", () => {
    const units = createStudyUnits(cards.slice(0, 1));
    const progress: ProgressMap = { [units[0].key]: entry(1) };
    expect(unitBelongsToView(units[0], "study", progress)).toBe(true);
    expect(unitBelongsToView(units[1], "study", progress)).toBe(true);
  });

  it("gates only unseen Study units by open pack membership", () => {
    const units = createStudyUnits(cards.slice(0, 2));
    const progress: ProgressMap = {
      [units[2].key]: {
        ...entry(1, "learning"),
        cardId: units[2].cardId,
        direction: units[2].direction,
      },
    };
    const packIdByCardId = { FC001: "CP001", FC002: "CP002" };

    expect(
      visibleUnits(
        units,
        "study",
        progress,
        { query: "", topic: "all", type: "all" },
        {},
        new Set(["CP001"]),
        packIdByCardId,
        "es",
      ).map((unit) => unit.cardId),
    ).toEqual(["FC001", "FC001", "FC002"]);
    expect(unitBelongsToView(units[2], "study", progress)).toBe(true);
  });

  it("performs Pack-State Migration from existing progress and favorites", () => {
    const progress: ProgressMap = {
      [unitKey("FC002", "hanzi-es")]: {
        ...entry(1),
        cardId: "FC002",
      },
    };
    const favorites: FavoriteMap = {
      FC003: { ...favoriteEntry(2), cardId: "FC003" },
    };

    expect(
      inferOpenPacksForPackStateMigration(
        ["CP001", "CP002", "CP003", "CP004"],
        { FC001: "CP001", FC002: "CP002", FC003: "CP003" },
        progress,
        favorites,
      ),
    ).toEqual(["CP001", "CP002", "CP003"]);
  });

  it("merges open packs by union within a reset boundary and honors newer resets", () => {
    const state = (
      openPackIds: string[],
      resetAt: number,
      clientUpdatedAt: number,
    ): CardPackState => ({
      openPackIds,
      resetAt,
      clientUpdatedAt,
      serverUpdatedAt: null,
      schemaVersion: 1,
    });

    expect(
      mergePackStates(state(["CP001", "CP003"], 0, 2), state(["CP001", "CP002"], 0, 3)),
    ).toMatchObject({ openPackIds: ["CP001", "CP002", "CP003"], resetAt: 0 });
    expect(
      mergePackStates(state(["CP001", "CP003"], 0, 4), state(["CP001"], 10, 1)),
    ).toMatchObject({ openPackIds: ["CP001"], resetAt: 10 });
  });

  it("unions guest packs into an account without applying the guest reset boundary", () => {
    const account: CardPackState = {
      openPackIds: ["CP001", "CP002"],
      resetAt: 100,
      clientUpdatedAt: 100,
      serverUpdatedAt: null,
      schemaVersion: 1,
    };
    const resetGuest: CardPackState = {
      ...account,
      openPackIds: ["CP001", "CP003"],
      resetAt: 200,
      clientUpdatedAt: 200,
    };

    expect(
      mergeGuestOpenPacks(
        ["CP001", "CP002", "CP003"],
        account,
        resetGuest,
        ["CP001"],
      ),
    ).toMatchObject({
      openPackIds: ["CP001", "CP002", "CP003"],
      resetAt: 100,
    });
  });

  it("keeps guest packs when a newer cloud reset boundary replaces stale account state", () => {
    const staleLocal: CardPackState = {
      openPackIds: ["CP001", "CP002", "CP003"],
      resetAt: 0,
      clientUpdatedAt: 20,
      serverUpdatedAt: null,
      schemaVersion: 1,
    };
    const resetCloud: CardPackState = {
      openPackIds: ["CP001"],
      resetAt: 100,
      clientUpdatedAt: 100,
      serverUpdatedAt: 100,
      schemaVersion: 1,
    };

    expect(
      mergePackStatesWithGuest(
        ["CP001", "CP002", "CP003"],
        staleLocal,
        resetCloud,
        ["CP003"],
      ),
    ).toMatchObject({
      openPackIds: ["CP001", "CP003"],
      resetAt: 100,
    });
  });

  it("recommends packs only when 80% of all units in open packs are mastered", () => {
    const units = createStudyUnits(cards.slice(0, 2));
    const progress: ProgressMap = Object.fromEntries(
      units.slice(0, 3).map((unit, index) => [
        unit.key,
        {
          ...entry(index + 1, "known"),
          cardId: unit.cardId,
          direction: unit.direction,
        },
      ]),
    );
    const memberships = { FC001: "CP001", FC002: "CP001" };

    expect(packOpeningThresholdReached(units, new Set(["CP001"]), memberships, progress)).toBe(false);
    progress[units[3].key] = {
      ...entry(4, "known"),
      cardId: units[3].cardId,
      direction: units[3].direction,
    };
    expect(packOpeningThresholdReached(units, new Set(["CP001"]), memberships, progress)).toBe(true);
  });

  it("upgrades legacy entries and drops entries from before a reset boundary", () => {
    const legacy = { [unitKey("FC001", "hanzi-es")]: entry(1) };
    const upgraded = entriesWithResetBoundary(legacy, 10);

    expect(upgraded[unitKey("FC001", "hanzi-es")]).toMatchObject({
      resetAt: 10,
      schemaVersion: 2,
    });
    expect(entriesAtResetBoundary(upgraded, 11)).toEqual({});
    expect(entriesAtResetBoundary(upgraded, 10)).toEqual(upgraded);
  });

  it("keeps what was studied after a reset the device had not heard of", () => {
    const before = unitKey("FC001", "hanzi-meaning");
    const after = unitKey("FC002", "hanzi-meaning");
    const same = unitKey("FC003", "hanzi-meaning");
    const kept = entriesSinceReset(
      { [before]: entry(9), [after]: entry(11), [same]: { ...entry(9), resetAt: 10 } }, 10,
    );
    expect(Object.keys(kept).sort()).toEqual([after, same]);
    expect(kept[after]).toMatchObject({ clientUpdatedAt: 11, resetAt: 10 });
  });

  it("includes both directions of a favorite card regardless of status", () => {
    const units = createStudyUnits(cards.slice(0, 1));
    const progress: ProgressMap = {
      [units[0].key]: entry(1, "known"),
      [units[1].key]: { ...entry(2), direction: "es-hanzi" },
    };
    const favorites: FavoriteMap = { FC001: favoriteEntry(3) };

    expect(
      units.every((unit) =>
        unitBelongsToView(unit, "favorites", progress, favorites),
      ),
    ).toBe(true);
    favorites.FC001 = favoriteEntry(4, false);
    expect(
      units.some((unit) =>
        unitBelongsToView(unit, "favorites", progress, favorites),
      ),
    ).toBe(false);
  });

  it("applies the existing topic and type filters to favorite queues", () => {
    const otherTopic = cards.find((card) => card.tema !== cards[0].tema)!;
    const selected = [cards[0], otherTopic];
    const units = createStudyUnits(selected);
    const favorites: FavoriteMap = Object.fromEntries(
      selected.map((card, index) => [
        card.id,
        { ...favoriteEntry(index + 1), cardId: card.id },
      ]),
    );

    const result = visibleUnits(
      units,
      "favorites",
      {},
      { query: "", topic: cards[0].tema, type: cards[0].tipo },
      favorites,
      new Set(["CP001"]),
      Object.fromEntries(selected.map((card) => [card.id, "CP001"])),
      "es",
    );

    expect(result).toHaveLength(2);
    expect(result.every((unit) => unit.cardId === cards[0].id)).toBe(true);
  });

  it("uses the newest client timestamp and lets cloud win exact ties", () => {
    const key = unitKey("FC001", "hanzi-es");
    const local = { [key]: entry(20, "learning") };
    const olderCloud = { [key]: entry(10, "known") };
    const tieCloud = { [key]: entry(20, "known") };

    expect(mergeCloudEntries(local, olderCloud).merged[key].status).toBe("learning");
    expect(mergeCloudEntries(local, olderCloud).localWinners).toEqual(local);
    expect(mergeCloudEntries(local, tieCloud).merged[key].status).toBe("known");
    expect(mergeCloudEntries(local, tieCloud).localWinners).toEqual({});
  });

  it("keeps local timestamps monotonic", () => {
    expect(nextClientTimestamp(entry(100), 20)).toBe(101);
  });

  it("merges favorite tombstones with newest-write-wins semantics", () => {
    const local = { FC001: favoriteEntry(20, false) };
    const olderCloud = { FC001: favoriteEntry(10, true) };
    const tieCloud = { FC001: favoriteEntry(20, true) };

    expect(mergeCloudEntries(local, olderCloud).merged.FC001.favorite).toBe(false);
    expect(mergeCloudEntries(local, olderCloud).localWinners).toEqual(local);
    expect(mergeCloudEntries(local, tieCloud).merged.FC001.favorite).toBe(true);
    expect(mergeCloudEntries(local, tieCloud).localWinners).toEqual({});
  });
});

it("merges local sources by timestamp with the later source winning exact ties", () => {
  const key = unitKey("FC001", "hanzi-es");
  const newest = entry(20, "known");
  expect(mergeLocalEntries(
    { [key]: entry(20) }, { [key]: entry(10) }, { [key]: newest },
  )).toEqual({ [key]: newest });
  const favorite = favoriteEntry(20, false);
  expect(mergeLocalEntries(
    { FC001: favoriteEntry(20) }, { FC001: favorite },
  )).toEqual({ FC001: favorite });
});

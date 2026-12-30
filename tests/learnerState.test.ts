import { loadFlashcards } from "../src/data/loadFlashcards";
import {
  entriesSent,
  freshLearner,
  hasUnsent,
  joinAccount,
  NO_GUEST as nobody,
  openGuest,
  openPack,
  packsSent,
  prepareToSend,
  receiveFavorites,
  receivePacks,
  receiveProgress,
  receiveStudyDays,
  recordAnswer,
  resetLearner,
  starCard,
  studyDaysSent,
  type LearnerState,
} from "../src/lib/learnerState";
import { mergePackStates, unitKey } from "../src/lib/study";
import type { CardPackState, FavoriteMap, ProgressEntry, ProgressMap, ProgressStatus, RecallOutcome, StudyDay, StudyDayMap } from "../src/types";

const catalog = {
  cards: loadFlashcards(),
  orderedPackIds: ["CP001", "CP002", "CP003"],
  packIdByCardId: { FC001: "CP001", FC002: "CP002", FC003: "CP003" },
};

const packs = (openPackIds: string[], resetAt = 0, clientUpdatedAt = resetAt): CardPackState => ({
  openPackIds, clientUpdatedAt, serverUpdatedAt: null, resetAt, schemaVersion: 1,
});
const answer = (state: LearnerState, cardId: string, now: number, status: "known" | "learning" = "known") =>
  recordAnswer(state, { cardId, direction: "hanzi-meaning", status, outcome: "recalled" }, catalog, "thisbrowser", now);
const key = (cardId: string) => unitKey(cardId, "hanzi-meaning");
const fresh = () => resetLearner(packs(["CP001"]));

/** An answer saved before directions had neutral names and entries a boundary. */
const legacy = (clientUpdatedAt: number): ProgressEntry => ({
  cardId: "FC001", direction: "hanzi-es", status: "learning", clientUpdatedAt, serverUpdatedAt: null, schemaVersion: 1,
});

describe("studying", () => {
  it("records an answer, a favorite and an opened pack, each still to be sent", () => {
    const state = openPack(starCard(answer(fresh(), "FC001", 5), "FC002", true, 6), "CP002", 7);
    expect(state.progress.entries[key("FC001")]).toMatchObject({ status: "known", clientUpdatedAt: 5, resetAt: 0 });
    expect(state.progress.unsent).toEqual(state.progress.entries);
    expect(state.favorites.unsent).toEqual(state.favorites.entries);
    expect(state.unsentPacks).toEqual(packs(["CP001", "CP002"], 0, 7));
    expect(openPack(state, "CP002", 9)).toBe(state);
  });

  it("dates a new answer after the one it replaces, even if the clock went back", () => {
    expect(answer(answer(fresh(), "FC001", 50), "FC001", 20).progress.entries[key("FC001")].clientUpdatedAt).toBe(51);
  });

  it("keeps the days of recalls until they add up to mastery or a miss clears them", () => {
    const DAY = 24 * 60 * 60 * 1000;
    const study = (state: LearnerState, day: number, status: ProgressStatus, outcome?: RecallOutcome) => recordAnswer(
      state, { cardId: "FC001", direction: "hanzi-meaning", status, outcome }, catalog, "thisbrowser", 1e12 + day * DAY,
    );
    const daysOf = (state: LearnerState) => state.progress.entries[key("FC001")].recallDays;
    const twice = study(study(fresh(), 0, "learning", "recalled"), 1, "learning", "recalled");
    expect(daysOf(twice)).toEqual(["2001-09-09", "2001-09-10"]);
    expect(daysOf(study(twice, 1, "learning", "recalled"))).toHaveLength(2);
    expect(daysOf(study(twice, 2, "learning"))).toHaveLength(2);
    expect(daysOf(study(twice, 2, "known", "recalled"))).toBeUndefined();
    expect(daysOf(study(twice, 2, "learning", "missed"))).toBeUndefined();
    // Answered before midnight and saved after it: the database refuses a third day.
    expect(daysOf(study(twice, 2, "learning", "recalled"))).toEqual(["2001-09-10", "2001-09-11"]);
  });

  it("leaves out counts of zero, which the database refuses", () => {
    const { entries } = recordAnswer(
      fresh(), { cardId: "FC001", direction: "hanzi-meaning", status: "learning" }, catalog, "thisbrowser", 5,
    ).progress;
    expect(entries[key("FC001")]).not.toHaveProperty("lapses");
    expect(entries[key("FC001")]).not.toHaveProperty("reviewStage");
  });
});

describe("opening a guest", () => {
  it("opens the packs they had studied when none were saved", () => {
    const { progress } = answer(fresh(), "FC003", 5);
    expect(openGuest({ ...nobody, progress }, catalog).packs.openPackIds).toEqual(["CP001", "CP003"]);
  });
});

describe("joining an account", () => {
  const guest = openPack(answer(answer(fresh(), "FC001", 50), "FC002", 150), "CP003", 160);

  it("adds everything a guest did, all of it still to be sent", () => {
    const { state, brought } = joinAccount(guest, nobody, catalog, 200);
    expect(Object.keys(state.progress.unsent)).toEqual([key("FC001"), key("FC002")]);
    expect(brought.packIds).toEqual(["CP001", "CP002", "CP003"]);
    expect(state.packs.openPackIds).toEqual(brought.packIds);
    expect(state.unsentPacks).toEqual(state.packs);
  });

  it("drops what the guest did before the account's reset", () => {
    const { state } = joinAccount(guest, { ...nobody, packs: packs(["CP001"], 100) }, catalog, 200);
    expect(Object.keys(state.progress.entries)).toEqual([key("FC002")]);
    expect(state.progress.unsent[key("FC002")].resetAt).toBe(100);
  });

  it("sends answers from earlier versions under today's names, and keeps them here as they are", () => {
    const old = { "FC001::hanzi-es": legacy(5) };
    const { state } = joinAccount({ ...nobody, progress: { entries: old, unsent: {} } }, nobody, catalog, 200);
    expect(state.progress.entries).toEqual(old);
    expect(state.progress.unsent).toEqual({
      [key("FC001")]: { ...legacy(5), direction: "hanzi-meaning", resetAt: 0, schemaVersion: 2 },
    });
  });
});

describe("hearing from the account", () => {
  const mine = answer(answer(fresh(), "FC001", 10), "FC002", 20);
  const theirs = (cardId: string, now: number): ProgressMap =>
    answer(fresh(), cardId, now, "learning").progress.entries;

  it("lets the newer answer win and the account's win a tie", () => {
    const cloud = { ...theirs("FC001", 10), ...theirs("FC002", 19) };
    const { entries, unsent } = receiveProgress(mine, cloud, true, catalog).progress;
    expect(entries[key("FC001")].status).toBe("learning");
    expect(entries[key("FC002")].status).toBe("known");
    expect(Object.keys(unsent)).toEqual([key("FC002")]);
  });

  it("leaves everything to be sent until the server itself has answered", () => {
    expect(receiveProgress(mine, theirs("FC001", 30), false, catalog).progress.unsent).toBe(mine.progress.unsent);
  });

  it("sends what the account lacks, even if it was thought to be sent", () => {
    const sent = entriesSent(mine, { progress: mine.progress.unsent, favorites: {} });
    expect(hasUnsent(sent)).toBe(false);
    expect(receiveProgress(sent, {}, true, catalog).progress.unsent).toEqual(mine.progress.entries);
  });

  it("reads up to the newest entry it took in, but not past one from a reset it has not heard of", () => {
    const at = (cardId: string, serverUpdatedAt: number, resetAt = 0) =>
      ({ [key(cardId)]: { ...theirs(cardId, 5)[key(cardId)], serverUpdatedAt, resetAt } });
    const state = receiveProgress(fresh(), { ...at("FC001", 500), ...at("FC002", 400) }, true, catalog);
    expect(state.progress.cursor).toBe(500);
    expect(receiveProgress(state, at("FC003", 900, 800), true, catalog).progress.cursor).toBe(500);
    expect(receiveProgress(state, at("FC003", 900), false, catalog).progress.cursor).toBe(500);
    expect(receiveProgress(state, {}, true, catalog, 500).progress.cursor).toBe(500);
  });

  it("does not send again what it only did not ask for", () => {
    const heard = (serverUpdatedAt: number) => receiveProgress(
      fresh(), { [key("FC001")]: { ...theirs("FC001", 5)[key("FC001")], serverUpdatedAt } }, true, catalog,
    );
    expect(receiveProgress(heard(300), {}, true, catalog, 400).progress.unsent).toEqual({});
    // It did ask for this one, so the account has lost it.
    expect(Object.keys(receiveProgress(heard(500), {}, true, catalog, 400).progress.unsent)).toEqual([key("FC001")]);
  });

  it("reads everything again when what is saved here is from different sides of a reset", () => {
    const { progress } = answer(fresh(), "FC001", 200);
    const saved = { ...nobody, progress: { ...progress, unsent: {}, cursor: 900 } };
    const join = (resetAt: number) => joinAccount(nobody, { ...saved, packs: packs(["CP001"], resetAt) }, catalog).state;
    expect(join(0).progress.cursor).toBe(900);
    expect(join(100).progress.cursor).toBeUndefined();
  });

  it("ignores entries from another side of a reset", () => {
    const after = starCard(resetLearner(packs(["CP001"], 100)), "FC001", true, 110).favorites.entries;
    expect(receiveFavorites(fresh(), after, true).favorites.entries).toEqual({});
  });

  it("keeps only what was studied after a reset elsewhere", () => {
    const state = receivePacks(mine, packs(["CP001"], 15), true);
    expect(Object.keys(state.progress.entries)).toEqual([key("FC002")]);
    expect(state.progress.unsent).toEqual(state.progress.entries);
    expect(state.progress.entries[key("FC002")].resetAt).toBe(15);
  });

  it("sends that again even if it had been sent, because the reset deleted it", () => {
    const sent = entriesSent(mine, { progress: mine.progress.unsent, favorites: {} });
    const state = receivePacks(sent, packs(["CP001"], 15), true);
    expect(Object.keys(state.progress.unsent)).toEqual([key("FC002")]);
  });

  it("keeps nothing on the device that resets, whatever its clock says", () => {
    const state = receivePacks(mine, packs(["CP001"], 15), true, { startingOver: true });
    expect(state.progress).toEqual({ entries: {}, unsent: {} });
  });

  it("joins open packs, and sends them when the account has fewer", () => {
    const state = openPack(fresh(), "CP002", 5);
    expect(receivePacks(state, packs(["CP001", "CP003"], 0, 9), true).unsentPacks?.openPackIds)
      .toEqual(["CP001", "CP002", "CP003"]);
    expect(receivePacks(state, state.packs, true).unsentPacks).toBeNull();
    expect(receivePacks(fresh(), null, true).unsentPacks).toEqual(fresh().packs);
  });
});

describe("sending", () => {
  it("still has to send what changed while it was sending", () => {
    const before = openPack(answer(answer(fresh(), "FC001", 1), "FC002", 1), "CP002", 2);
    const during = openPack(answer(before, "FC001", 3), "CP003", 4);
    const after = entriesSent(during, { progress: before.progress.unsent, favorites: {} });
    expect(Object.keys(after.progress.unsent)).toEqual([key("FC001")]);
    expect(packsSent(before, before.packs, before.packs).unsentPacks).toBeNull();
    expect(packsSent(during, before.packs, before.packs).unsentPacks?.openPackIds).toContain("CP003");
  });
});

type Entry = ProgressEntry | FavoriteMap[string] | StudyDay;

/** An account that refuses what the database rules refuse, and tells only what changed since a device's cursor. */
class Account {
  progress: ProgressMap = {};
  favorites: FavoriteMap = {};
  studyDays: StudyDayMap = {};
  packs: CardPackState | null = null;
  private time = 1000;

  exchange(device: LearnerState): LearnerState {
    let state = device;
    if (state.unsentPacks) {
      const sent = state.unsentPacks;
      this.packs = this.packs ? mergePackStates(sent, this.packs) : sent;
      state = packsSent(state, sent, this.packs);
    }
    state = this.tell(state);
    const { progress, favorites, studyDays } = prepareToSend(state, catalog);
    this.accept(this.progress, progress.unsent);
    this.accept(this.favorites, favorites.unsent);
    this.accept(this.studyDays, studyDays.unsent);
    state = entriesSent(state, { progress: progress.unsent, favorites: favorites.unsent });
    return this.tell(studyDaysSent(state, studyDays.unsent));
  }

  reset(at: number): LearnerState {
    this.packs = packs(["CP001"], at);
    this.progress = {};
    this.favorites = {};
    this.studyDays = {};
    return resetLearner(this.packs);
  }

  private tell(device: LearnerState): LearnerState {
    let state = receivePacks(device, this.packs, true);
    const [progress, favorites, days] = [state.progress.cursor ?? 0, state.favorites.cursor ?? 0, state.studyDays.cursor ?? 0];
    state = receiveProgress(state, this.since(this.progress, progress), true, catalog, progress);
    state = receiveFavorites(state, this.since(this.favorites, favorites), true, favorites);
    return receiveStudyDays(state, this.since(this.studyDays, days), true, days);
  }

  private since<T extends Entry>(own: Record<string, T>, cursor: number): Record<string, T> {
    return Object.fromEntries(Object.entries(own).filter(([, entry]) => entry.serverUpdatedAt! >= cursor));
  }

  private accept<T extends Entry>(own: Record<string, T>, sent: Record<string, T>) {
    this.time += 1;
    for (const [id, entry] of Object.entries(sent)) {
      expect(entry.resetAt).toBe(this.packs?.resetAt);
      expect(entry.clientUpdatedAt).toBeGreaterThanOrEqual(own[id]?.clientUpdatedAt ?? 0);
      own[id] = { ...entry, serverUpdatedAt: this.time };
    }
  }
}

it("leaves two devices and their account the same, whatever each did while offline", () => {
  let seed = 7;
  const random = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  for (let round = 0; round < 60; round += 1) {
    const account = new Account();
    const devices = [0, 1].map(() => joinAccount(freshLearner("CP001"), nobody, catalog, 0).state);
    let lastReset = 0;
    for (let now = 1; now <= 80; now += 1) {
      const which = random(2);
      const cardId = `FC00${1 + random(3)}`;
      const action = random(21);
      if (action < 9) {
        devices[which] = recordAnswer(
          devices[which],
          { cardId, direction: "hanzi-meaning", status: random(2) ? "known" : "learning", outcome: "recalled" },
          catalog, `device${which}`, now,
        );
      } else if (action < 13) devices[which] = starCard(devices[which], cardId, random(2) === 1, now);
      else if (action < 15) devices[which] = openPack(devices[which], `CP00${2 + random(2)}`, now);
      else if (action < 19) devices[which] = account.exchange(devices[which]);
      // Another visit, which starts from what was saved.
      else if (action < 20) devices[which] = joinAccount(nobody, devices[which], catalog, now).state;
      else {
        lastReset = now;
        devices[which] = account.reset(now);
      }
    }
    // The second time around, each hears what the other sent last.
    for (const which of [0, 1, 0, 1]) devices[which] = account.exchange(devices[which]);

    for (const device of devices) {
      expect(hasUnsent(device)).toBe(false);
      expect(device.studyDays.unsent).toEqual({});
      expect(device.progress.entries).toEqual(account.progress);
      expect(device.favorites.entries).toEqual(account.favorites);
      expect(device.studyDays.entries).toEqual(account.studyDays);
      expect(device.packs).toEqual(account.packs);
    }
    for (const entry of Object.values(account.progress)) expect(entry.clientUpdatedAt).toBeGreaterThan(lastReset);
  }
});

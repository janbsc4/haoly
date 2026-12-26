import { loadFlashcards } from "../src/data/loadFlashcards";
import {
  entriesSent,
  freshLearner,
  hasUnsent,
  joinAccount,
  openGuest,
  openPack,
  packsSent,
  prepareToSend,
  receiveFavorites,
  receivePacks,
  receiveProgress,
  recordAnswer,
  resetLearner,
  starCard,
  type LearnerState,
  type SavedLearner,
} from "../src/lib/learnerState";
import { mergePackStates, unitKey } from "../src/lib/study";
import type { CardPackState, FavoriteMap, ProgressEntry, ProgressMap } from "../src/types";

const catalog = {
  cards: loadFlashcards(),
  orderedPackIds: ["CP001", "CP002", "CP003"],
  packIdByCardId: { FC001: "CP001", FC002: "CP002", FC003: "CP003" },
};
const nobody: SavedLearner = {
  progress: { entries: {}, unsent: {} }, favorites: { entries: {}, unsent: {} }, packs: null, unsentPacks: null,
};

const packs = (openPackIds: string[], resetAt = 0, clientUpdatedAt = resetAt): CardPackState => ({
  openPackIds, clientUpdatedAt, serverUpdatedAt: null, resetAt, schemaVersion: 1,
});
const answer = (state: LearnerState, cardId: string, now: number, status: "known" | "learning" = "known") =>
  recordAnswer(state, { cardId, direction: "hanzi-meaning", status, outcome: "recalled" }, now);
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

  it("leaves out counts of zero, which the database refuses", () => {
    const { entries } = recordAnswer(
      fresh(), { cardId: "FC001", direction: "hanzi-meaning", status: "learning" }, 5,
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
    const { state, guestPackIds } = joinAccount(guest, nobody, catalog, 200);
    expect(Object.keys(state.progress.unsent)).toEqual([key("FC001"), key("FC002")]);
    expect(guestPackIds).toEqual(["CP001", "CP002", "CP003"]);
    expect(state.packs.openPackIds).toEqual(guestPackIds);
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

  it("keeps nothing on the device that resets, whatever its clock says", () => {
    const state = receivePacks(mine, packs(["CP001"], 15), true, true);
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

/** An account that refuses what the database rules refuse. */
class Account {
  progress: ProgressMap = {};
  favorites: FavoriteMap = {};
  packs: CardPackState | null = null;

  exchange(device: LearnerState): LearnerState {
    let state = device;
    if (state.unsentPacks) {
      const sent = state.unsentPacks;
      this.packs = this.packs ? mergePackStates(sent, this.packs) : sent;
      state = packsSent(state, sent, this.packs);
    }
    state = this.tell(state);
    const { progress, favorites } = prepareToSend(state, catalog);
    this.accept(this.progress, progress.unsent);
    this.accept(this.favorites, favorites.unsent);
    return this.tell(entriesSent(state, { progress: progress.unsent, favorites: favorites.unsent }));
  }

  reset(at: number): LearnerState {
    this.packs = packs(["CP001"], at);
    this.progress = {};
    this.favorites = {};
    return resetLearner(this.packs);
  }

  private tell(state: LearnerState): LearnerState {
    return receiveFavorites(
      receiveProgress(receivePacks(state, this.packs, true), this.progress, true, catalog), this.favorites, true,
    );
  }

  private accept<T extends ProgressMap[string] | FavoriteMap[string]>(own: Record<string, T>, sent: Record<string, T>) {
    for (const [id, entry] of Object.entries(sent)) {
      expect(entry.resetAt).toBe(this.packs?.resetAt);
      expect(entry.clientUpdatedAt).toBeGreaterThanOrEqual(own[id]?.clientUpdatedAt ?? 0);
      own[id] = entry;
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
      const action = random(20);
      if (action < 9) devices[which] = answer(devices[which], cardId, now, random(2) ? "known" : "learning");
      else if (action < 13) devices[which] = starCard(devices[which], cardId, random(2) === 1, now);
      else if (action < 15) devices[which] = openPack(devices[which], `CP00${2 + random(2)}`, now);
      else if (action < 19) devices[which] = account.exchange(devices[which]);
      else {
        lastReset = now;
        devices[which] = account.reset(now);
      }
    }
    // The second time around, each hears what the other sent last.
    for (const which of [0, 1, 0, 1]) devices[which] = account.exchange(devices[which]);

    for (const device of devices) {
      expect(hasUnsent(device)).toBe(false);
      expect(device.progress.entries).toEqual(account.progress);
      expect(device.favorites.entries).toEqual(account.favorites);
      expect(device.packs).toEqual(account.packs);
    }
    for (const entry of Object.values(account.progress)) expect(entry.clientUpdatedAt).toBeGreaterThan(lastReset);
  }
});

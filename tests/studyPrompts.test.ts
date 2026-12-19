import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  INITIAL_PROMPT_STATE,
  STUDY_PROMPTS_KEY,
  choosePrompt,
  loadPromptState,
  markCard,
  promptClosed,
  promptShown,
  reconcilePromptState,
  resetPromptStateForTests,
  savePromptState,
  type PromptContext,
  type PromptState,
} from "../src/lib/studyPrompts";

const both: PromptContext = { accountAvailable: false, installAvailable: true, remindersAvailable: true };
const onlyReminders: PromptContext = { accountAvailable: false, installAvailable: false, remindersAvailable: true };

const marked = (count: number, state: PromptState = INITIAL_PROMPT_STATE) =>
  Array.from({ length: count }).reduce<PromptState>((value) => markCard(value), state);

describe("which study prompt shows", () => {
  it("shows nothing before the third marked card", () => {
    expect(choosePrompt(marked(2), both)).toBeNull();
  });

  it("invites installation from the third mark", () => {
    expect(choosePrompt(marked(3), both)).toBe("install");
  });

  it("stays quiet when installation is not possible", () => {
    expect(choosePrompt(marked(5), { accountAvailable: false, installAvailable: false, remindersAvailable: false })).toBeNull();
  });

  it("asks about reminders at the sixth mark when no install invitation applies", () => {
    expect(choosePrompt(marked(5), onlyReminders)).toBeNull();
    expect(choosePrompt(marked(6), onlyReminders)).toBe("reminders");
  });

  it("waits for the install invitation to be shown before asking about reminders", () => {
    expect(choosePrompt(marked(6), both)).toBe("install");
  });

  it("never asks about reminders while the install invitation is still open", () => {
    const open = promptShown(marked(3), "install");
    expect(choosePrompt(marked(9, open), both)).toBe("install");
  });

  it("asks about reminders only after the install invitation closed and three more marks", () => {
    const closedAtFour = promptClosed(promptShown(marked(4), "install"), "install");
    expect(choosePrompt(marked(2, closedAtFour), both)).toBeNull(); // 6 marks: sixth, but too soon
    expect(choosePrompt(marked(3, closedAtFour), both)).toBe("reminders"); // 7 marks
  });

  it("measures the gap from when the install invitation closed, not from when it appeared", () => {
    const closedAtTen = promptClosed(promptShown(marked(10), "install"), "install");
    expect(choosePrompt(marked(2, closedAtTen), both)).toBeNull();
    expect(choosePrompt(marked(3, closedAtTen), both)).toBe("reminders");
  });

  it("keeps the gap the other way round: install waits three marks after reminders closed", () => {
    const reminded = promptClosed(promptShown(marked(6), "reminders"), "reminders");
    expect(choosePrompt(marked(2, reminded), both)).toBeNull();
    expect(choosePrompt(marked(3, reminded), both)).toBe("install");
  });

  it("asks about reminders once", () => {
    const answered = promptClosed(promptShown(marked(6), "reminders"), "reminders");
    expect(choosePrompt(marked(20, answered), onlyReminders)).toBeNull();
  });

  it("does not repeat the install invitation after it was closed", () => {
    const closed = promptClosed(promptShown(marked(3), "install"), "install");
    expect(choosePrompt(marked(1, closed), { accountAvailable: false, installAvailable: true, remindersAvailable: false })).toBeNull();
  });

  it("asks for the account from the first card in an installed app, until it is closed", () => {
    const context: PromptContext = { accountAvailable: true, installAvailable: false, remindersAvailable: true };
    expect(choosePrompt(INITIAL_PROMPT_STATE, context)).toBe("account");
    const open = promptShown(INITIAL_PROMPT_STATE, "account");
    expect(choosePrompt(marked(9, open), context)).toBe("account");
    const closed = promptClosed(marked(5, open), "account");
    expect(choosePrompt(marked(2, closed), context)).toBeNull();
    expect(choosePrompt(marked(3, closed), context)).toBe("reminders");
  });

  it("treats signing in as an answer to the account prompt", () => {
    const open = promptShown(marked(4), "account");
    expect(reconcilePromptState(open, onlyReminders).accountClosedAt).toBe(4);
  });

  it("closes a shown prompt that no longer applies so it cannot block the other one", () => {
    const stale = promptShown(marked(4), "install");
    const settled = reconcilePromptState(stale, onlyReminders);
    expect(settled.installClosedAt).toBe(4);
    expect(reconcilePromptState(stale, both)).toBe(stale);
  });
});

describe("saved prompt state", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetPromptStateForTests();
  });

  it("keeps the mark count and what was closed across visits", () => {
    const state = promptClosed(promptShown(marked(4), "install"), "install");
    savePromptState(state);
    expect(loadPromptState()).toEqual(state);
    expect(JSON.parse(window.localStorage.getItem(STUDY_PROMPTS_KEY)!)).toMatchObject({ marks: 4, installClosedAt: 4 });
  });

  it("keeps answers saved before the account prompt existed", () => {
    const old = { marks: 8, installShown: true, installClosedAt: 3, remindersShown: true, remindersClosedAt: 7 };
    window.localStorage.setItem(STUDY_PROMPTS_KEY, JSON.stringify(old));
    expect(loadPromptState()).toEqual({ ...old, accountShown: false, accountClosedAt: null });
  });

  it("starts over from unreadable saved state", () => {
    window.localStorage.setItem(STUDY_PROMPTS_KEY, '{"marks":"many"}');
    expect(loadPromptState()).toEqual(INITIAL_PROMPT_STATE);
    window.localStorage.setItem(STUDY_PROMPTS_KEY, "not json");
    expect(loadPromptState()).toEqual(INITIAL_PROMPT_STATE);
  });

  it("falls back to memory for the visit when storage is blocked", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => { throw new Error("Blocked"); });
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
    savePromptState(marked(5));
    expect(loadPromptState().marks).toBe(5);
    vi.restoreAllMocks();
  });
});

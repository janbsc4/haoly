/**
 * Decides which invitation, if any, appears above the study card. Everything here is pure
 * apart from the small saved state, so the rules can be tested without rendering.
 */
export const STUDY_PROMPTS_KEY = "yuwenke:study-prompts:v1";

export const INSTALL_FIRST_MARK = 3;
export const REMINDERS_FIRST_MARK = 6;
/** Marks the learner must make between one prompt closing and the next one appearing. */
export const PROMPT_GAP = 3;

export type StudyPrompt = "account" | "install" | "reminders";

export interface PromptState {
  /** Cards marked as learning or known in any view; skipping never counts. */
  marks: number;
  accountShown: boolean;
  accountClosedAt: number | null;
  installShown: boolean;
  /** The mark count when the install invitation was closed, or null while still open. */
  installClosedAt: number | null;
  remindersShown: boolean;
  remindersClosedAt: number | null;
}

export interface PromptContext {
  /** Signed out in an installed app that cannot see the browser's progress. */
  accountAvailable: boolean;
  /** Installing is possible on this phone or tablet and the learner has not turned it down. */
  installAvailable: boolean;
  /** The browser supports push, the feature is configured, and the question was not answered yet. */
  remindersAvailable: boolean;
}

export const INITIAL_PROMPT_STATE: PromptState = {
  marks: 0,
  accountShown: false,
  accountClosedAt: null,
  installShown: false,
  installClosedAt: null,
  remindersShown: false,
  remindersClosedAt: null,
};

/** The prompt to show at this card transition, or null. Never two at once or back to back. */
export function choosePrompt(state: PromptState, context: PromptContext): StudyPrompt | null {
  const { marks } = state;
  // A prompt that was shown must be closed, then followed by a quiet stretch, before another one.
  const quietSince = (shown: boolean, closedAt: number | null) =>
    !shown || (closedAt !== null && marks - closedAt >= PROMPT_GAP);
  const accountQuiet = quietSince(state.accountShown, state.accountClosedAt);
  const installQuiet = quietSince(state.installShown, state.installClosedAt);
  const remindersQuiet = quietSince(state.remindersShown, state.remindersClosedAt);

  // Due from the first card: the sooner the learner signs in, the less there is to lose.
  const accountDue = context.accountAvailable && state.accountClosedAt === null;
  if (accountDue && installQuiet && remindersQuiet) return "account";

  const installDue = context.installAvailable && state.installClosedAt === null && marks >= INSTALL_FIRST_MARK;
  if (installDue && accountQuiet && remindersQuiet) return "install";

  const remindersDue = context.remindersAvailable && state.remindersClosedAt === null && marks >= REMINDERS_FIRST_MARK;
  if (remindersDue && accountQuiet && installQuiet) return "reminders";
  return null;
}

/** Closes a prompt that was shown but can no longer apply (signed in, installed elsewhere, permission revoked), so it cannot block the others forever. */
export function reconcilePromptState(state: PromptState, context: PromptContext): PromptState {
  let next = state;
  if (next.accountShown && next.accountClosedAt === null && !context.accountAvailable) next = promptClosed(next, "account");
  if (next.installShown && next.installClosedAt === null && !context.installAvailable) next = promptClosed(next, "install");
  if (next.remindersShown && next.remindersClosedAt === null && !context.remindersAvailable) next = promptClosed(next, "reminders");
  return next;
}

export function markCard(state: PromptState): PromptState {
  return { ...state, marks: state.marks + 1 };
}

export function promptShown(state: PromptState, prompt: StudyPrompt): PromptState {
  return { ...state, [`${prompt}Shown`]: true };
}

export function promptClosed(state: PromptState, prompt: StudyPrompt): PromptState {
  return { ...state, [`${prompt}Shown`]: true, [`${prompt}ClosedAt`]: state.marks };
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const isClosedAt = (value: unknown): value is number | null => value === null || isCount(value);

function parseState(raw: string | null): PromptState {
  if (!raw) return INITIAL_PROMPT_STATE;
  try {
    // States saved before the account prompt existed lack its fields; keep what they do have.
    const saved = JSON.parse(raw) as Partial<Record<keyof PromptState, unknown>>;
    const value: Record<keyof PromptState, unknown> = { ...INITIAL_PROMPT_STATE, ...saved };
    if (
      isCount(value.marks) && typeof value.accountShown === "boolean" && isClosedAt(value.accountClosedAt) && typeof value.installShown === "boolean" && isClosedAt(value.installClosedAt) &&
      typeof value.remindersShown === "boolean" && isClosedAt(value.remindersClosedAt)
    ) {
      return value as PromptState;
    }
  } catch {
    // Unreadable saved state starts over rather than blocking the study screen.
  }
  return INITIAL_PROMPT_STATE;
}

// Used when the browser blocks localStorage, so the rules still hold within the visit.
let memoryState: PromptState = INITIAL_PROMPT_STATE;

export function loadPromptState(): PromptState {
  try {
    return parseState(window.localStorage.getItem(STUDY_PROMPTS_KEY));
  } catch {
    return memoryState;
  }
}

export function savePromptState(state: PromptState): void {
  memoryState = state;
  try {
    window.localStorage.setItem(STUDY_PROMPTS_KEY, JSON.stringify(state));
  } catch {
    // Kept in memory for the visit.
  }
}

export function resetPromptStateForTests(): void {
  memoryState = INITIAL_PROMPT_STATE;
}

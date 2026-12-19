/**
 * Decides which invitation, if any, appears above the study card. Everything here is pure
 * apart from the small saved state, so the rules can be tested without rendering.
 */
export const STUDY_PROMPTS_KEY = "yuwenke:study-prompts:v1";

export const INSTALL_FIRST_MARK = 3;
export const REMINDERS_FIRST_MARK = 6;
/** Marks the learner must make between one prompt closing and the next one appearing. */
export const PROMPT_GAP = 3;

export type StudyPrompt = "install" | "reminders";

export interface PromptState {
  /** Cards marked as learning or known in any view; skipping never counts. */
  marks: number;
  installShown: boolean;
  /** The mark count when the install invitation was closed, or null while still open. */
  installClosedAt: number | null;
  remindersShown: boolean;
  remindersClosedAt: number | null;
}

export interface PromptContext {
  /** Installing is possible on this phone or tablet and the learner has not turned it down. */
  installAvailable: boolean;
  /** The browser supports push, the feature is configured, and the question was not answered yet. */
  remindersAvailable: boolean;
}

export const INITIAL_PROMPT_STATE: PromptState = {
  marks: 0,
  installShown: false,
  installClosedAt: null,
  remindersShown: false,
  remindersClosedAt: null,
};

/** The prompt to show at this card transition, or null. Never two at once or back to back. */
export function choosePrompt(state: PromptState, context: PromptContext): StudyPrompt | null {
  const { marks } = state;
  // A prompt that was shown must be closed, then followed by a quiet stretch, before the other one.
  const quietSince = (shown: boolean, closedAt: number | null) =>
    !shown || (closedAt !== null && marks - closedAt >= PROMPT_GAP);

  const installDue = context.installAvailable && state.installClosedAt === null && marks >= INSTALL_FIRST_MARK;
  if (installDue && quietSince(state.remindersShown, state.remindersClosedAt)) return "install";

  const remindersDue = context.remindersAvailable && state.remindersClosedAt === null && marks >= REMINDERS_FIRST_MARK;
  if (remindersDue && quietSince(state.installShown, state.installClosedAt)) return "reminders";
  return null;
}

/** Closes a prompt that was shown but can no longer apply (installed elsewhere, permission revoked), so it cannot block the other one forever. */
export function reconcilePromptState(state: PromptState, context: PromptContext): PromptState {
  let next = state;
  if (next.installShown && next.installClosedAt === null && !context.installAvailable) next = promptClosed(next, "install");
  if (next.remindersShown && next.remindersClosedAt === null && !context.remindersAvailable) next = promptClosed(next, "reminders");
  return next;
}

export function markCard(state: PromptState): PromptState {
  return { ...state, marks: state.marks + 1 };
}

export function promptShown(state: PromptState, prompt: StudyPrompt): PromptState {
  return prompt === "install" ? { ...state, installShown: true } : { ...state, remindersShown: true };
}

export function promptClosed(state: PromptState, prompt: StudyPrompt): PromptState {
  return prompt === "install"
    ? { ...state, installShown: true, installClosedAt: state.marks }
    : { ...state, remindersShown: true, remindersClosedAt: state.marks };
}

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;
const isClosedAt = (value: unknown): value is number | null => value === null || isCount(value);

function parseState(raw: string | null): PromptState {
  if (!raw) return INITIAL_PROMPT_STATE;
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof PromptState, unknown>>;
    if (
      isCount(value.marks) && typeof value.installShown === "boolean" && isClosedAt(value.installClosedAt) &&
      typeof value.remindersShown === "boolean" && isClosedAt(value.remindersClosedAt)
    ) {
      return value as unknown as PromptState;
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

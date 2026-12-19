import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  SERVER_INSTALL_STATE,
  getInstallState,
  isAppleHomeScreenApp,
  isPhoneOrTablet,
  rememberInstallDismissed,
  subscribeToInstallState,
  type InstallState,
} from "./homeScreen";
import { remindersAskable } from "./remindersSupport";
import {
  choosePrompt,
  loadPromptState,
  markCard,
  promptClosed,
  promptShown,
  reconcilePromptState,
  savePromptState,
  type PromptContext,
  type PromptState,
  type StudyPrompt,
} from "./studyPrompts";

const installable = (install: InstallState) =>
  install.kind === "native" || install.kind === "ios" || install.kind === "android-menu";

interface UseStudyPromptsOptions {
  /** Changes whenever a new card (or the summary) comes in; prompts only change then. */
  transitionKey: string;
  /** The study screen has finished loading, so there is a card to show next to a prompt. */
  ready: boolean;
  /** A dialog or the conversation is open: leave the screen alone. */
  blocked: boolean;
  /** Accounts are configured and nobody is signed in. */
  signedOut: boolean;
}

export function useStudyPrompts({ transitionKey, ready, blocked, signedOut }: UseStudyPromptsOptions) {
  const install = useSyncExternalStore(subscribeToInstallState, getInstallState, () => SERVER_INSTALL_STATE);
  const [shown, setShown] = useState<StudyPrompt | null>(null);
  // Read from storage once on the client, then kept in step with it.
  const stateRef = useRef<PromptState | null>(null);
  const evaluatedKey = useRef<string | null>(null);

  const state = useCallback(() => (stateRef.current ??= loadPromptState()), []);
  const save = useCallback((next: PromptState) => {
    stateRef.current = next;
    savePromptState(next);
  }, []);

  useEffect(() => {
    if (!ready || evaluatedKey.current === transitionKey) return;
    // Marked even while blocked: a prompt must not slide in mid-card once the dialog closes.
    evaluatedKey.current = transitionKey;
    if (blocked) return;
    const context: PromptContext = {
      accountAvailable: signedOut && isAppleHomeScreenApp(),
      installAvailable: installable(install) && !install.dismissed && isPhoneOrTablet(),
      remindersAvailable: remindersAskable(),
    };
    const reconciled = reconcilePromptState(state(), context);
    const stillOpen =
      shown !== null &&
      reconciled[`${shown}ClosedAt`] === null;
    const next = stillOpen ? shown : choosePrompt(reconciled, context);
    save(next && next !== shown ? promptShown(reconciled, next) : reconciled);
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- the prompt is
       decided at card transitions only, so it cannot be derived during render. */
    setShown(next);
  }, [blocked, install, ready, save, shown, signedOut, state, transitionKey]);

  const recordMark = useCallback(() => save(markCard(state())), [save, state]);

  const closePrompt = useCallback(
    (prompt: StudyPrompt) => {
      if (prompt === "install") rememberInstallDismissed();
      save(promptClosed(state(), prompt));
      setShown((current) => (current === prompt ? null : current));
    },
    [save, state],
  );

  // Signing in answers the account prompt at once, without waiting for the next card.
  const prompt = shown === "account" && !signedOut ? null : shown;
  return { prompt, install, recordMark, closePrompt };
}

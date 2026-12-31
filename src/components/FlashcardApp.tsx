import {
  lazy,
  Suspense,
  type ComponentType,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
} from "react";
import { flushSync } from "react-dom";

import type {
  CardType,
  CardPack,
  Filters,
  Flashcard,
  Locale,
  SessionTally,
  StudyView,
  PackIdByCardId,
} from "../types";
import {
  createStudyUnits,
  matchesFilters,
  packOpeningThresholdReached,
  progressForStudyUnits,
  unitBelongsToView,
  visibleUnits,
} from "../lib/study";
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
} from "../lib/studySession";
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  homeUrl,
  LOCALE_STORAGE_KEY,
  localeUrl,
  localized,
  parseLocaleFromPath,
} from "../lib/locale";
import { cardScrollDelta } from "../lib/cardScroll";
import type { SwipeDirection } from "../lib/cardSwipe";
import type { SwipeableCard } from "../lib/cardSwipeGestures";
import type { playMasteryMoment } from "../lib/masteryMoment";
import { hasCardTexts, loadCardTexts } from "../lib/cardTexts";
import { applyLocaleMetadata } from "../lib/documentMetadata";
import { messages, topicDisplayLabel, type Messages } from "../lib/messages";
import {
  chineseVoiceOptions,
  isSpeechMuted,
  preferredVoiceUri,
  setPreferredVoice,
  setSpeechMuted,
  speakChinese,
  speechAwaitsTap,
  speechSupported,
  stopSpeaking,
  subscribeToFirstTap,
  subscribeToVoices,
  type ChineseVoiceOption,
} from "../lib/speech";
import { useMenu } from "../hooks/useMenu";
import { useProgressSync } from "../hooks/useProgressSync";
import { AppIcon } from "./AppIcon";
import { Modal } from "./Modal";
import { requestNativeInstall } from "../lib/homeScreen";
import { hasStoredReminders, remindersConfigured, remindersMenuAvailable } from "../lib/remindersSupport";
import { studyPromptMenu } from "../lib/studyPromptMenu";
import { useStudyPrompts } from "../lib/useStudyPrompts";
import type { CardAction } from "./CardMenu";
import { StudyCard } from "./StudyCard";
import { CardPackDialogs } from "./CardPackDialogs";
import { CardPackBooster } from "./CardPackBooster";

interface FlashcardAppProps {
  cards: Flashcard[];
  packs: CardPack[];
  packIdByCardId: PackIdByCardId;
  initialLocale?: Locale;
}

// A lazy component that renders at once after `load()` has finished, instead
// of suspending for one more tick, so a view transition can show it in its
// update callback without waiting (issue #16). React's lazy calls `then` on
// what the factory returns, and this one answers synchronously once loaded.
function preloadableLazy<Props>(importComponent: () => Promise<{ default: ComponentType<Props> }>) {
  type Module = { default: ComponentType<Props> };
  let loaded: Module | undefined;
  const load = () => importComponent().then((module) => (loaded = module));
  const Component = lazy(() => {
    const module = loaded;
    return module ? ({ then: (resolve: (value: Module) => void) => resolve(module) } as Promise<Module>) : load();
  });
  return [Component, load] as const;
}

const [Conversation, loadConversation] = preloadableLazy(() => import("./Conversation"));
const [ListeningDrills, loadListening] = preloadableLazy(() => import("./ListeningDrills"));
// Email forms and account management are big and rarely opened.
const [Stats, loadStats] = preloadableLazy(() => import("./Stats"));
const SignInDialog = lazy(() => import("./SignInDialog"));
const AccountSettingsDialog = lazy(() => import("./AccountSettingsDialog"));
const loadStudyPrompts = () => import("./StudyPrompts");
const PromptBanner = lazy(() => loadStudyPrompts().then((module) => ({ default: module.PromptBanner })));
const PromptDialogs = lazy(() => loadStudyPrompts().then((module) => ({ default: module.PromptDialogs })));

// Every device that opted in under this account stops, while its token still proves who is asking.
async function beforeAccountDeleted(idToken: string): Promise<void> {
  if (!remindersConfigured()) return;
  const { removeAccountReminders } = await import("../lib/reminders");
  await removeAccountReminders(idToken);
}

const PACK_OPENING_DURATION_MS = 1050;
const PACK_TRIGGER_OPENING_DURATION_MS = 160;

const EMPTY_FILTERS: Filters = { query: "", topic: "all", type: "all" };
const VOICE_SAMPLE_TEXT = "你好，很高兴认识你。";

function reducedMotionRequested(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

const MORPH_LOAD_WAIT_MS = 1000;
let latestMorph = 0;

// Cards, empty states, and the chat panel differ in size; morph one into the
// other so switching views resizes the card instead of jumping. When the new
// view loads lazily, the morph waits for `ready` (at most a second, so a slow
// load never freezes the tab) before it starts: snapshotting the loading
// placeholder would fade the card out instead, and waiting inside the update
// callback leaves iOS Safari showing a snapshot cut off at the status bar
// (issue #16).
async function morphMainCard(update: () => void, ready?: Promise<unknown>) {
  if (typeof document.startViewTransition !== "function" || reducedMotionRequested()) {
    update();
    return;
  }
  const morph = ++latestMorph;
  if (ready) {
    await Promise.race([ready, new Promise((resolve) => window.setTimeout(resolve, MORPH_LOAD_WAIT_MS))]);
    // Another tab was chosen while this one loaded.
    if (morph !== latestMorph) return;
  }
  const transition = document.startViewTransition(() => {
    flushSync(update);
    // The study panel fades its content in on every view; the morph already
    // blends old into new, so skip to the end instead of fading twice.
    for (const element of document.querySelectorAll(".session-panel > *")) {
      for (const animation of element.getAnimations()) animation.finish();
    }
  });
  // A tab chosen mid-morph replaces this transition, and WebKit rejects the
  // replaced one's `ready` without marking it handled: Safari would report an
  // uncaught AbortError. The new morph carries on, so there is nothing to do.
  transition.ready.catch(() => undefined);
}

function initials(
  name: string | null,
  email: string | null,
  fallback: string,
): string {
  const source = name?.trim() || email?.split("@")[0] || fallback;
  return source
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase())
    .join("");
}

/** Long enough for the first card, its fonts and the learner's progress to go first. */
const OTHER_LANGUAGE_DELAY_MS = 3000;
const PROMPT_PINYIN_STORAGE_KEY = "yuwenke:prompt-pinyin:v1";

function readPreference(key: string): string | null {
  try {
    return window.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writePreference(key: string, value: string): void {
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // Preferences are optional; progress storage reports its own failures.
  }
}

export default function FlashcardApp({
  cards,
  packs,
  packIdByCardId,
  initialLocale = DEFAULT_LOCALE,
}: FlashcardAppProps) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const m = messages[locale];
  const orderedPackIds = useMemo(() => packs.map((pack) => pack.id), [packs]);
  const packTitleById = useMemo(
    () =>
      Object.fromEntries(
        packs.map((pack) => [pack.id, localized(pack.title, locale)]),
      ),
    [packs, locale],
  );
  const units = useMemo(() => createStudyUnits(cards), [cards]);
  const topics = useMemo(
    () => [...new Set(cards.map((card) => card.tema))].sort((a, b) =>
      topicDisplayLabel(locale, a).localeCompare(topicDisplayLabel(locale, b), locale),
    ),
    [cards, locale],
  );
  const {
    progress,
    studyDays,
    favorites,
    openPackIds,
    ready,
    storageAvailable,
    user,
    syncState,
    firebaseConfigured,
    firebaseReady,
    notice,
    resetting,
    setStatus,
    setFavorite,
    openPack,
    resetStudy,
    signIn,
    signOut,
    deleteAccount,
    retry,
    clearNotice,
  } = useProgressSync({ cards, orderedPackIds, packIdByCardId, beforeAccountDeleted });
  const openPackIdSet = useMemo(() => new Set(openPackIds), [openPackIds]);

  // Converse, Listen and the stats each replace the study workspace; at most one is open.
  const [panel, setPanel] = useState<"chat" | "listen" | "stats" | null>(null);
  const chatOpen = panel === "chat";
  const listenOpen = panel === "listen";
  const statsOpen = panel === "stats";
  const panelOpen = panel !== null;
  const [activeView, setActiveView] = useState<StudyView>("study");
  const [initializedOwner, setInitializedOwner] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [searchOpen, setSearchOpen] = useState(false);
  const [draftFilters, setDraftFilters] = useState<Filters>(EMPTY_FILTERS);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [cardMenuOpen, setCardMenuOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceOptions, setVoiceOptions] = useState<ChineseVoiceOption[]>(
    () => chineseVoiceOptions(),
  );
  const [preferredVoice, setPreferredVoiceState] = useState(() => preferredVoiceUri());
  const [speechMuted, setSpeechMutedState] = useState(() => isSpeechMuted());
  const awaitsTap = useSyncExternalStore(subscribeToFirstTap, speechAwaitsTap, () => false);
  const speechSilent = speechMuted || awaitsTap;
  const [promptPinyin, setPromptPinyin] = useState(
    () => readPreference(PROMPT_PINYIN_STORAGE_KEY) !== "off",
  );
  const [voiceInstructionsOpen, setVoiceInstructionsOpen] = useState(false);
  const [packsOpen, setPacksOpen] = useState(false);
  const [packTriggerOpening, setPackTriggerOpening] = useState(false);
  const [packToConfirm, setPackToConfirm] = useState<CardPack | null>(null);
  const [packOpening, setPackOpening] = useState(false);
  const [openedOutsideStudy, setOpenedOutsideStudy] = useState<CardPack | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [promptDialog, setPromptDialog] = useState<"install" | "reminders" | null>(null);
  const [session, setSession] = useState<StudySession | null>(null);
  const [sessionNonce, setSessionNonce] = useState(0);
  /** Whether the last answer moved its card to Mastered, for screen readers. */
  const [earnedMastery, setEarnedMastery] = useState(false);
  const [queueContext, setQueueContext] = useState<string | null>(null);
  const previousOpenPackIdsRef = useRef(openPackIds);

  const searchRef = useRef<HTMLInputElement>(null);
  const searchButtonRef = useRef<HTMLButtonElement>(null);
  const promptRef = useRef<HTMLHeadingElement>(null);
  const answerRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const sessionPanelRef = useRef<HTMLElement>(null);
  const decisionAreaRef = useRef<HTMLDivElement>(null);
  const cardScrollArmedRef = useRef(false);
  const masteredTabRef = useRef<HTMLButtonElement>(null);
  const playMasteryRef = useRef<typeof playMasteryMoment>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const studyProgress = useMemo(
    () => progressForStudyUnits(cards, progress),
    [cards, progress],
  );
  const packUnitCounts = useMemo(
    () =>
      Object.fromEntries(
        packs.map((pack) => [
          pack.id,
          units.filter((unit) => packIdByCardId[unit.cardId] === pack.id).length,
        ]),
      ),
    [packIdByCardId, packs, units],
  );
  const suggestedPack = useMemo(
    () =>
      packs.find((pack) => !openPackIdSet.has(pack.id)) ?? null,
    [openPackIdSet, packs],
  );
  const suggestionEligible = useMemo(
    () =>
      suggestedPack !== null &&
      packOpeningThresholdReached(
        units,
        openPackIdSet,
        packIdByCardId,
        studyProgress,
      ),
    [openPackIdSet, packIdByCardId, studyProgress, suggestedPack, units],
  );

  // Every mastered card, unlike `counts`, which follows the filters.
  const masteredInMenu = accountOpen
    ? units.filter((unit) => unitBelongsToView(unit, "mastered", studyProgress)).length
    : 0;

  const counts = useMemo(() => {
    const filtered = units.filter((unit) => matchesFilters(unit.card, filters, locale));
    return {
      study: visibleUnits(units, "study", studyProgress, filters, favorites, openPackIdSet, packIdByCardId, locale).length,
      mastered: filtered.filter((unit) =>
        unitBelongsToView(unit, "mastered", studyProgress),
      ).length,
      favorites: filtered.filter((unit) =>
        unitBelongsToView(unit, "favorites", studyProgress, favorites),
      ).length,
    };
  }, [favorites, filters, locale, openPackIdSet, packIdByCardId, studyProgress, units]);

  const hasFilters = filters.query.trim() !== "" || filters.topic !== "all" || filters.type !== "all";
  const filterCount = Number(filters.topic !== "all") + Number(filters.type !== "all");
  const searchLabel = filters.query.trim() ? m.search.triggerWithQuery : m.search.trigger;
  const filterLabel = filterCount > 0 ? m.filters.triggerWithCount(filterCount) : m.filters.trigger;
  const saved = useMemo(() => ({ progress: studyProgress, favorites }), [studyProgress, favorites]);
  const card = session ? currentCard(session, saved) : null;
  const current = card?.unit;
  const revealed = session?.revealed ?? false;
  const completed = session?.completed ?? false;
  const currentFavorite = current
    ? favorites[current.cardId]?.favorite ?? false
    : false;
  const ownerKey = user?.uid ?? "guest";
  const viewInitialized = initializedOwner === ownerKey;
  // Until progress and the saved view load, the static shell renders with
  // placeholders where counts, the view heading, the account and the card go.
  const loaded = ready && viewInitialized;
  const desiredQueueContext = useMemo(
    () =>
      JSON.stringify([
        activeView,
        filters.query,
        filters.topic,
        filters.type,
        ownerKey,
        sessionNonce,
      ]),
    [activeView, filters, ownerKey, sessionNonce],
  );
  const queueReady = queueContext === desiredQueueContext;
  // Rebuild the queue during render, not in an effect: an effect would commit
  // one frame of the loading placeholder on every view switch or search
  // keystroke, which flashes as a dark block on phones. React discards this
  // render and redoes it with the new queue before anything reaches the DOM.
  // Only the context resets the queue; progress, favorites and open packs
  // change constantly during a session and are repaired incrementally by the
  // effects below, which keep the current card, revealed state, and order. An
  // empty session has nothing to keep, so it starts once there are cards.
  if (loaded && (!queueReady || (session?.queue.length === 0 && counts[activeView] > 0))) {
    setSession(startSession({
      view: activeView, units, progress: studyProgress, favorites, openPackIds: openPackIdSet, packIdByCardId, filters, locale,
    }));
    setQueueContext(desiredQueueContext);
  }

  useEffect(() => {
    applyLocaleMetadata(locale);
  }, [locale]);

  const uid = user?.uid;
  useEffect(() => {
    // Keeps the server's copy of this device current after signing in or out,
    // travelling or switching language. Learners without reminders load nothing.
    if (!ready || !hasStoredReminders()) return;
    void import("../lib/reminders").then(({ syncReminders }) => syncReminders());
  }, [ready, uid, locale]);

  useEffect(() => subscribeToVoices(() => setVoiceOptions(chineseVoiceOptions())), []);

  useEffect(() => {
    const syncConversationLink = () => {
      const linked = window.location.hash === "#conversation";
      setPanel((current) => (linked ? "chat" : current === "chat" ? null : current));
    };
    // Read the landing link after hydration; the static page has no URL fragment.
    syncConversationLink();
    window.addEventListener("hashchange", syncConversationLink);
    return () => window.removeEventListener("hashchange", syncConversationLink);
  }, []);

  // Once the first card is up, so that switching language is instant and works offline.
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => {
      for (const other of SUPPORTED_LOCALES) void loadCardTexts(cards, other);
    }, OTHER_LANGUAGE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [cards, ready]);

  /** Resolves to false when the cards' texts are not here and cannot be fetched. */
  const showLocale = useCallback(async (next: Locale) => {
    if (!hasCardTexts(cards, next) && !(await loadCardTexts(cards, next))) return false;
    setLocale(next);
    writePreference(LOCALE_STORAGE_KEY, next);
    return true;
  }, [cards]);

  useEffect(() => {
    const handlePopState = () => {
      const fromPath = parseLocaleFromPath(window.location.pathname);
      if (fromPath && fromPath !== locale) void showLocale(fromPath);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [locale, showLocale]);

  useEffect(() => {
    if (!ready || viewInitialized) return;
    const stored = readPreference("yuwenke:last-view:v1");
    const savedView = stored === "discover" ? "study" : stored;
    const candidate = savedView && Object.hasOwn(counts, savedView) && counts[savedView as StudyView] > 0
      ? savedView as StudyView : null;
    const initial = candidate ?? "study";
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- one-time
       hydration of the persisted view after the dataset becomes ready. */
    setActiveView(initial);
    setInitializedOwner(ownerKey);
  }, [counts, ownerKey, ready, viewInitialized]);

  useEffect(() => {
    if (loaded) writePreference("yuwenke:last-view:v1", activeView);
  }, [activeView, loaded]);

  useEffect(() => {
    const previous = new Set(previousOpenPackIdsRef.current);
    previousOpenPackIdsRef.current = openPackIds;
    const newlyOpened = new Set(openPackIds.filter((packId) => !previous.has(packId)));
    if (newlyOpened.size === 0 || !queueReady) return;
    const additions = units.filter(
      (unit) =>
        newlyOpened.has(packIdByCardId[unit.cardId]) &&
        unitBelongsToView(unit, "study", studyProgress) &&
        matchesFilters(unit.card, filters, locale),
    );
    setSession((current) => current && addUnits(current, additions));
  }, [filters, locale, openPackIds, packIdByCardId, queueReady, studyProgress, units]);

  useEffect(() => {
    // Focus moves screen readers to the answer; preventScroll stops the page from
    // jumping while the prompt is still compacting above it.
    if (revealed) answerRef.current?.focus({ preventScroll: true });
  }, [revealed]);

  const currentKey = current?.key;
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    // The first card renders where the page starts; only later reveals and cards scroll.
    if (!cardScrollArmedRef.current) {
      cardScrollArmedRef.current = true;
      return;
    }
    let cancelled = false;
    // Measure once the prompt has finished gliding, so the card has its final height.
    const glides = card.getAnimations?.({ subtree: true }) ?? [];
    Promise.all(glides.map((animation) => animation.finished))
      .then(() => {
        if (cancelled) return;
        const decisionTop = decisionAreaRef.current?.getBoundingClientRect().top ?? Infinity;
        const delta = cardScrollDelta(
          card.getBoundingClientRect(),
          Math.min(window.innerHeight, decisionTop),
        );
        if (delta === 0) return;
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        window.scrollBy({ top: delta, behavior: reduceMotion ? "auto" : "smooth" });
      })
      // A glide cancelled by the next card is fine; that card schedules its own scroll.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [revealed, currentKey]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(clearNotice, 6000);
    return () => window.clearTimeout(timeout);
  }, [clearNotice, notice]);

  useMenu(accountOpen, useCallback(() => setAccountOpen(false), []), accountMenuRef);

  const closeFilterSheet = useCallback(() => {
    setFilterSheetOpen(false);
  }, []);

  const closeLogin = useCallback(() => {
    setLoginOpen(false);
  }, []);

  const closeAccountSettings = useCallback(() => {
    setAccountSettingsOpen(false);
  }, []);

  const closeVoice = useCallback(() => {
    setVoiceOpen(false);
    setVoiceInstructionsOpen(false);
  }, []);

  const changeSpeechMuted = useCallback((muted: boolean) => {
    setSpeechMuted(muted);
    setSpeechMutedState(muted);
    if (muted) stopSpeaking();
  }, []);

  const togglePromptPinyin = useCallback(() => {
    writePreference(PROMPT_PINYIN_STORAGE_KEY, promptPinyin ? "off" : "on");
    setPromptPinyin(!promptPinyin);
  }, [promptPinyin]);

  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeHelp = useCallback(() => setHelpOpen(false), []);

  const changeLocale = useCallback(
    async (next: Locale) => {
      if (next === locale || !(await showLocale(next))) return;
      window.history.pushState(null, "", `${localeUrl(next)}${chatOpen ? "#conversation" : ""}`);
    },
    [locale, chatOpen, showLocale],
  );

  // Whether something lies over the card, so neither a prompt nor a shortcut may act on it.
  // Every new dialog belongs here.
  const cardCovered = panelOpen || filterSheetOpen || helpOpen || loginOpen || accountSettingsOpen ||
    voiceOpen || accountOpen || cardMenuOpen || packsOpen || packToConfirm !== null || resetConfirmOpen || promptDialog !== null;

  const prompts = useStudyPrompts({
    transitionKey: `${activeView}:${sessionNonce}:${session?.index}:${completed}`,
    ready: loaded && queueReady,
    blocked: cardCovered,
    signedOut: firebaseConfigured && user === null,
  });
  const { recordMark } = prompts;
  const promptBanner = prompts.prompt ? (
    <Suspense fallback={null}>
      <PromptBanner
        prompt={prompts.prompt}
        locale={locale}
        installKind={prompts.install.kind}
        onClose={prompts.closePrompt}
        onShowInstallSteps={() => setPromptDialog("install")}
        onSignIn={() => setLoginOpen(true)}
        onOpenReminderSettings={() => setPromptDialog("reminders")}
      />
    </Suspense>
  ) : null;
  const installMenuAvailable = ["native", "ios", "android-menu"].includes(prompts.install.kind);

  const moveOn = useCallback((next: StudySession) => {
    setSession(next);
    setCardMenuOpen(false);
    if (!next.completed) window.setTimeout(() => promptRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!queueReady || !session) return;
    const next = leaveCardOutsideView(session, saved);
    /* eslint-disable-next-line react-hooks/set-state-in-effect -- reactive
       repair: the current card just left the view, so move past it. */
    if (next !== session) moveOn(next);
  }, [moveOn, queueReady, saved, session]);

  const showAnswer = useCallback(() => setSession((current) => current && reveal(current)), []);

  /** `leaving` is what a swipe takes away. Returns whether the card's move to Mastered takes it instead. */
  const choose = useCallback((choice: Choice, leaving?: HTMLElement | null) => {
    const answered = session && answerCard(session, choice, saved);
    if (!answered) return false;
    const { unit, status, outcome, earnedMastery } = answered.answer;
    const element = cardRef.current;
    const playMastery = earnedMastery && element ? playMasteryRef.current : null;
    // Before the next card takes its place.
    if (element) playMastery?.({ card: element, leaving, tab: masteredTabRef.current, muted: speechMuted });
    setEarnedMastery(earnedMastery);
    setStatus(unit.cardId, unit.direction, status, outcome);
    recordMark();
    moveOn(answered.session);
    return playMastery !== null;
  }, [moveOn, recordMark, saved, session, setStatus, speechMuted]);

  const skip = useCallback(() => {
    if (card?.offersSkip && session) moveOn(skipCard(session, saved));
  }, [card, moveOn, saved, session]);

  const primaryLabel = m.decisions[card?.primary ?? "continue"];
  const menuActions: CardAction[] = [
    ...(card && !card.isMastered
      ? [{ label: m.decisions.alreadyKnown, shortcut: "2", perform: () => choose("secondary") }]
      : []),
    ...(card?.offersSkip ? [{ label: m.session.skip, shortcut: "3", perform: skip }] : []),
  ];

  /** In Mastered and Favorites, where nobody has to choose it to go on. */
  const offersMove = card !== null && card.isMastered && !card.isReview;

  const swipeableCard = useEffectEvent((): SwipeableCard | null => {
    const element = cardRef.current;
    if (!element || !card || !session || cardMenuOpen) return null;
    return {
      element,
      key: `${session.index}:${card.unit.key}:${revealed}`,
      revealed,
      labels: revealed
        ? { right: primaryLabel, left: card.offersMissed ? m.decisions.missed : undefined }
        : { right: m.session.reveal, left: m.session.reveal },
    };
  });

  // At once, so that the next card is there when the swiped one starts to leave.
  const answerSwipe = useEffectEvent((direction: SwipeDirection, leaving: HTMLElement | null) => flushSync(() => {
    if (revealed) return choose(direction === "right" ? "primary" : "missed", leaving);
    showAnswer();
    return false;
  }));

  useEffect(() => {
    let stop: (() => void) | undefined;
    let unmounted = false;
    import("../lib/cardSwipeGestures")
      .then(({ followSwipes }) => {
        const panel = sessionPanelRef.current;
        if (panel && !unmounted) {
          stop = followSwipes(panel, () => swipeableCard(), (direction, leaving) => answerSwipe(direction, leaving));
        }
      })
      // Offline before it loaded: the buttons still answer.
      .catch(() => undefined);
    import("../lib/masteryMoment")
      .then((module) => {
        playMasteryRef.current = module.playMasteryMoment;
      })
      .catch(() => undefined);
    return () => {
      unmounted = true;
      stop?.();
    };
  }, []);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    searchRef.current?.focus();
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    searchButtonRef.current?.focus();
  }, []);

  useEffect(() => {
    if (searchOpen && !panelOpen) searchRef.current?.focus();
  }, [searchOpen, panelOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!loaded) return;
      const target = event.target as HTMLElement | null;
      const inField =
        target instanceof Element &&
        target.matches("input, select, textarea, button, [contenteditable='true']");
      if (event.key === "Escape" && accountOpen) {
        setAccountOpen(false);
        accountButtonRef.current?.focus();
        return;
      }
      if (event.key === "Escape" && cardMenuOpen) {
        setCardMenuOpen(false);
        cardRef.current?.querySelector<HTMLElement>(".card-menu-button")?.focus();
        return;
      }
      if (cardCovered) return;
      if (event.key === "Escape") {
        if (searchOpen) closeSearch();
        return;
      }
      if (event.key === "/" && !inField) {
        event.preventDefault();
        openSearch();
        return;
      }
      if (inField || !current) return;
      if (event.code === "Space" || event.key === " ") {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        // One action per press: holding Space must not reveal and advance repeatedly.
        if (event.repeat) return;
        if (revealed) choose("primary");
        else showAnswer();
      } else if (event.key === "1") {
        choose("missed");
      } else if (event.key === "2") {
        choose("secondary");
      } else if (event.key === "3") {
        skip();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [accountOpen, cardCovered, cardMenuOpen, choose, closeSearch, current, loaded, openSearch, revealed, searchOpen, showAnswer, skip]);

  const changeQuery = (event: ChangeEvent<HTMLInputElement>) => {
    setFilters((value) => ({ ...value, query: event.target.value }));
  };

  const clearQuery = () => {
    setFilters((value) => ({ ...value, query: "" }));
    searchRef.current?.focus();
  };

  const resetFilters = () => setFilters(EMPTY_FILTERS);

  const changeView = (view: StudyView) => {
    const update = () => {
      setPanel(null);
      setActiveView(view);
      setAccountOpen(false);
    };
    if (window.location.hash === "#conversation") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (panelOpen || view !== activeView) void morphMainCard(update);
    else update();
  };

  const startNewSession = () => setSessionNonce((value) => value + 1);

  const openPanel = (next: "listen" | "stats", ready: Promise<unknown>) => {
    if (panel === next) return;
    if (window.location.hash === "#conversation") {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    void morphMainCard(() => {
      setPanel(next);
      setAccountOpen(false);
    }, ready);
  };

  const requestOpenPack = (pack: CardPack) => {
    setPacksOpen(false);
    setPackOpening(false);
    setPackToConfirm(pack);
  };

  const confirmOpenPack = () => {
    if (!packToConfirm || packOpening) return;
    setPackOpening(true);
  };

  const requestPacksFromTrigger = () => {
    if (packTriggerOpening) return;
    setOpenedOutsideStudy(null);
    if (reducedMotionRequested()) {
      setPacksOpen(true);
      return;
    }
    setPackTriggerOpening(true);
  };

  useEffect(() => {
    if (!packTriggerOpening) return;
    const timeout = window.setTimeout(() => {
      setPackTriggerOpening(false);
      setPacksOpen(true);
    }, PACK_TRIGGER_OPENING_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [packTriggerOpening]);

  useEffect(() => {
    if (!packOpening || !packToConfirm) return;
    const timeout = window.setTimeout(() => {
      openPack(packToConfirm.id);
      if (activeView !== "study") {
        setOpenedOutsideStudy(packToConfirm);
        setPacksOpen(true);
      }
      setPackOpening(false);
      setPackToConfirm(null);
    }, reducedMotionRequested() ? 0 : PACK_OPENING_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [activeView, openPack, packOpening, packToConfirm]);

  const confirmReset = async () => {
    if (await resetStudy()) {
      setResetConfirmOpen(false);
      setPacksOpen(false);
      setAccountOpen(false);
      setSessionNonce((value) => value + 1);
    }
  };

  const syncLabel = user
    ? syncState === "syncing"
      ? m.sync.syncing
      : syncState === "synced"
        ? m.sync.synced
        : syncState === "offline"
          ? m.sync.offline
          : syncState === "error"
            ? m.sync.error
            : m.sync.local
    : m.sync.guest;

  return (
    // On narrow screens the chat pins this frame to the visual viewport, not the
    // shell: WebKit keeps tinting the status bar with the last fixed element that
    // touched the top for as long as that element renders, and the frame stops
    // rendering (display: contents) once the chat closes (issue #17).
    <div className={`app-frame${chatOpen ? " app-frame--chat" : ""}`}>
      <div className={`app-shell${chatOpen ? " app-shell--chat" : ""}`} aria-busy={!loaded}>
        <header className="site-header">
          <a className="brand" href={homeUrl()} aria-label={m.brand.homeAria}>
            <img
              className="brand-mark"
              src={`${import.meta.env.BASE_URL}haoly-mark.png`}
              alt=""
              width="48"
              height="48"
            />
            <span>
              <strong>Haoly</strong>
              <small>{m.brand.tagline}</small>
            </span>
          </a>

          <nav className="view-tabs" aria-label={m.viewsAria} inert={!loaded}>
            {(Object.keys(m.views) as StudyView[]).map((view) => (
              <button
                type="button"
                key={view}
                ref={view === "mastered" ? masteredTabRef : undefined}
                className={loaded && !panelOpen && view === activeView ? "is-active" : ""}
                aria-current={loaded && !panelOpen && view === activeView ? "page" : undefined}
                onClick={() => changeView(view)}
              >
                <AppIcon name={view} />
                <span>{m.views[view]}</span>
                <span className="count-pill">
                  {loaded ? (
                    <span key="count" className="count-value">{counts[view]}</span>
                  ) : (
                    <span key="pending" className="count-skeleton skeleton" />
                  )}
                </span>
              </button>
            ))}
            <button
              type="button"
              className={loaded && listenOpen ? "is-active" : ""}
              aria-current={loaded && listenOpen ? "page" : undefined}
              onPointerDown={() => void loadListening()}
              onClick={() => openPanel("listen", loadListening())}
            >
              <AppIcon name="listen" />
              <span>{locale === "es" ? "Escucha" : "Listen"}</span>
            </button>
            <button
              type="button"
              className={loaded && chatOpen ? "is-active" : ""}
              aria-current={loaded && chatOpen ? "page" : undefined}
              // Fetch the chat on touch, not on click, so it is usually ready by the time the tab opens.
              onPointerDown={() => void loadConversation()}
              onClick={() => { if (!chatOpen) void morphMainCard(() => setPanel("chat"), loadConversation()); }}
            >
              <AppIcon name="chat" />
              <span>{locale === "es" ? "Conversa" : "Converse"}</span>
            </button>
          </nav>

          <div className="header-tools">
            {loaded ? (
              <div className="account-area">
                <span className={`sync-label sync-${syncState}`} role="status" title={syncLabel}>
                  <span className="sync-status-text">{syncLabel}</span>
                </span>
                {syncState === "error" && user ? (
                  <button className="text-button" type="button" onClick={() => void retry()}>
                    {m.sync.retry}
                  </button>
                ) : null}
                <div className="account-menu-wrap" ref={accountMenuRef}>
                  <button
                    type="button"
                    className={`avatar-button${user ? "" : " save-progress"}`}
                    aria-label={m.account.menuAria}
                    aria-haspopup="menu"
                    aria-expanded={accountOpen}
                    ref={accountButtonRef}
                    onClick={() => setAccountOpen((value) => !value)}
                  >
                    {user ? initials(user.displayName, user.email, m.account.initialsFallback) : <AppIcon name="account" />}
                  </button>
                  {accountOpen ? (
                    <div className="account-menu" role="menu" aria-label={m.account.yourAccount}>
                      <strong>{user?.displayName || m.account.yourAccount}</strong>
                      <span>{user ? user.email : m.sync.guest}</span>
                      <button
                        type="button"
                        role="menuitem"
                        className="account-menu-toggle"
                        onPointerDown={() => void loadStats()}
                        onClick={() => {
                          setAccountOpen(false);
                          openPanel("stats", loadStats());
                        }}
                      >
                        {m.account.stats}
                        {masteredInMenu > 0
                          ? <span>{m.account.statsMastered(masteredInMenu)}</span>
                          : null}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        aria-label={m.voice.trigger}
                        aria-haspopup="dialog"
                        onClick={() => {
                          setAccountOpen(false);
                          setVoiceOpen(true);
                        }}
                      >
                        {m.voice.title}
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountOpen(false);
                          openHelp();
                        }}
                      >
                        {m.help.trigger}
                      </button>
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        className="account-menu-toggle"
                        aria-checked={promptPinyin}
                        onClick={togglePromptPinyin}
                      >
                        {m.account.promptPinyin}
                        <i className="menu-switch" aria-hidden="true" />
                      </button>
                      {installMenuAvailable ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            if (prompts.install.kind === "native") void requestNativeInstall();
                            else setPromptDialog("install");
                          }}
                        >
                          {studyPromptMenu[locale].install}
                        </button>
                      ) : null}
                      {remindersMenuAvailable() ? (
                        <button
                          type="button"
                          role="menuitem"
                          aria-haspopup="dialog"
                          onClick={() => {
                            setAccountOpen(false);
                            setPromptDialog("reminders");
                          }}
                        >
                          {studyPromptMenu[locale].reminders}
                        </button>
                      ) : null}
                      {SUPPORTED_LOCALES.length > 1 ? (
                        <div className="account-menu-locale" role="group" aria-label={m.localeSwitcher.aria}>
                          <span aria-hidden="true">{m.localeSwitcher.aria}</span>
                          <div className="locale-switcher">
                            {SUPPORTED_LOCALES.map((option) => (
                              <button
                                key={option}
                                type="button"
                                role="menuitemradio"
                                className={option === locale ? "is-active" : ""}
                                aria-checked={option === locale}
                                aria-label={m.localeSwitcher.name[option]}
                                onClick={() => void changeLocale(option)}
                              >
                                {m.localeSwitcher.label[option]}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      {user ? (<>
                        <button
                          type="button"
                          role="menuitem"
                          aria-haspopup="dialog"
                          onClick={() => {
                            setAccountOpen(false);
                            setAccountSettingsOpen(true);
                          }}
                        >
                          {m.account.settings}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setAccountOpen(false);
                            setResetConfirmOpen(true);
                          }}
                        >
                          {m.account.resetStudy}
                        </button>
                        <button type="button" role="menuitem" onClick={() => void signOut()}>
                          {m.account.signOut}
                        </button>
                      </>) : (
                        <button
                          type="button"
                          role="menuitem"
                          title={firebaseConfigured ? undefined : m.account.syncUnavailableTitle}
                          onClick={() => {
                            setAccountOpen(false);
                            setLoginOpen(true);
                          }}
                        >
                          {m.account.signIn}
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="account-area">
                <span className="avatar-skeleton skeleton" />
              </div>
            )}
          </div>
        </header>


        {!storageAvailable ? (
          <div className="inline-alert" role="status">
            {m.storageWarning}
          </div>
        ) : null}

        {notice ? (
          <div className="toast" role="status">
            <span>{m.notices[notice]}</span>
            <button type="button" aria-label={m.toastCloseAria} onClick={clearNotice}>
              <AppIcon name="close" />
            </button>
          </div>
        ) : null}

        {loaded && chatOpen && <Suspense fallback={<p role="status">{locale === "es" ? "Cargando…" : "Loading…"}</p>}>
          <Conversation
            key={`${user?.uid ?? "guest"}:${locale}`}
            cards={cards}
            progress={studyProgress}
            locale={locale}
            owner={user?.uid ?? null}
            muted={speechMuted}
            configured={firebaseConfigured && import.meta.env.PUBLIC_CHAT_ENABLED === "true" && Boolean(import.meta.env.PUBLIC_CHAT_API_URL)}
            onSignIn={() => setLoginOpen(true)}
            onReviewCard={(id) => {
              const card = cards.find((item) => item.id === id);
              if (!card) return;
              const cardUnits = units.filter((unit) => unit.cardId === id);
              changeView(cardUnits.some((unit) => studyProgress[unit.key]?.status === "learning") ? "study" : "mastered");
              setFilters({ ...EMPTY_FILTERS, query: card.hanzi });
              setSearchOpen(true);
            }}
          />
        </Suspense>}
        {loaded && listenOpen && <Suspense fallback={<p role="status">{locale === "es" ? "Cargando…" : "Loading…"}</p>}>
          <ListeningDrills
            key={`${ownerKey}:${locale}`}
            cards={cards}
            openPackIds={openPackIdSet}
            packIdByCardId={packIdByCardId}
            progress={progress}
            locale={locale}
            muted={speechMuted}
            hasChineseVoice={voiceOptions.length > 0}
            onUnmute={() => changeSpeechMuted(false)}
            onOpenVoiceSettings={() => setVoiceOpen(true)}
          />
        </Suspense>}
        {loaded && statsOpen && <Suspense fallback={<p role="status">{locale === "es" ? "Cargando…" : "Loading…"}</p>}>
          <Stats
            key={ownerKey}
            units={units}
            packs={packs}
            packIdByCardId={packIdByCardId}
            openPackIds={openPackIdSet}
            cards={cards}
            progress={progress}
            studyDays={studyDays}
            locale={locale}
            onBack={() => changeView("study")}
          />
        </Suspense>}
        <div className="study-workspace" hidden={loaded && panelOpen}>
        <div className="study-heading">
          {loaded ? (
            <>
              <h1>{m.views[activeView]}</h1>
              <p>{m.viewDescriptions[activeView]}</p>
            </>
          ) : (
            <>
              <div className="heading-title-skeleton skeleton" />
              <div className="heading-text-skeleton skeleton" />
            </>
          )}
        </div>
        <div className="study-controls" inert={!loaded}>
          <div className="study-toolbar">
            <PacksButton
              open={packsOpen}
              opening={packTriggerOpening}
              onClick={requestPacksFromTrigger}
              m={m}
            />
            <div className="study-toolbar-actions">
              {/* Rendered only once loaded: the static page can't know the saved mute choice or speech support. */}
              {loaded && speechSupported() ? (
                <button
                  type="button"
                  className="button sound-toggle"
                  aria-label={m.voice.muteToggle}
                  aria-pressed={speechSilent}
                  title={speechSilent ? m.voice.unmuteToggle : m.voice.muteToggle}
                  onClick={() => changeSpeechMuted(!speechSilent)}
                >
                  <AppIcon name={speechSilent ? "muted" : "sound"} />
                </button>
              ) : null}
              <button
                type="button"
                className={`button search-trigger${searchOpen || filters.query.trim() ? " is-active" : ""}`}
                aria-expanded={searchOpen}
                aria-controls="study-search"
                aria-keyshortcuts="/"
                aria-label={searchLabel}
                title={searchLabel}
                ref={searchButtonRef}
                onClick={searchOpen ? closeSearch : openSearch}
              >
                <AppIcon name={searchOpen ? "close" : "search"} />
              </button>
              <button
                type="button"
                className={`button filter-trigger${filterCount > 0 ? " is-active" : ""}`}
                aria-label={filterLabel}
                title={filterLabel}
                onClick={() => {
                  setDraftFilters(filters);
                  setFilterSheetOpen(true);
                }}
                aria-haspopup="dialog"
                aria-expanded={filterSheetOpen}
              >
                <AppIcon name="filters" />
                {filterCount > 0 ? <span className="filter-count" aria-hidden="true">{filterCount}</span> : null}
              </button>
              <button
                type="button"
                className="button stats-trigger"
                aria-label={m.account.stats}
                title={m.account.stats}
                onPointerDown={() => void loadStats()}
                onClick={() => openPanel("stats", loadStats())}
              >
                <AppIcon name="stats" />
              </button>
            </div>
          </div>
          <div className="search-row" id="study-search" hidden={!searchOpen}>
            <div className="search-field">
              <span className="search-icon"><AppIcon name="search" /></span>
              <input
                type="text"
                role="searchbox"
                aria-label={m.search.aria}
                placeholder={m.search.placeholder}
                value={filters.query}
                onChange={changeQuery}
                ref={searchRef}
              />
              {filters.query ? (
                <button
                  type="button"
                  aria-label={m.search.clearAria}
                  onClick={clearQuery}
                >
                  <AppIcon name="close" />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <main className="study-layout">
          <p className="sr-only" role="status">{earnedMastery ? m.card.earnedMastery : null}</p>
          <section className="session-panel" ref={sessionPanelRef} aria-label={m.session.panelAria(m.views[activeView])}>
            {!loaded || !queueReady ? (
              <div className="queue-loading" aria-live="polite">
                <div className="loading-progress skeleton" />
                <div className="loading-card skeleton" />
                <p>{loaded ? m.session.queueLoading : m.session.loading}</p>
              </div>
            ) : session && card ? (
              <>
                {promptBanner}
                <div className="session-progress" aria-live="polite">
                  <div>
                    <span>
                      {m.session.progressLabel(session.index + 1, session.queue.length)}
                    </span>
                    <span className="direction-badge">
                      {card.unit.card.tipo === "concepto"
                        ? m.directions.concept
                        : card.unit.direction === "hanzi-meaning"
                          ? m.directions.toMeaning
                          : m.directions.toHanzi}
                    </span>
                  </div>
                  <div
                    className="progress-track"
                    role="progressbar"
                    aria-label={m.session.progressAria}
                    aria-valuemin={0}
                    aria-valuemax={session.queue.length}
                    aria-valuenow={session.index + 1}
                  >
                    <span style={{ width: `${((session.index + 1) / session.queue.length) * 100}%` }} />
                  </div>
                </div>

                <StudyCard
                  unit={card.unit}
                  packTitle={packTitleById[packIdByCardId[card.unit.cardId]]}
                  review={card.isReview}
                  revealed={revealed}
                  favorite={currentFavorite}
                  muted={speechMuted}
                  showPromptPinyin={promptPinyin}
                  menuActions={menuActions}
                  menuOpen={cardMenuOpen}
                  onMenuOpenChange={setCardMenuOpen}
                  onToggleFavorite={() =>
                    setFavorite(card.unit.cardId, !currentFavorite)
                  }
                  promptRef={promptRef}
                  cardRef={cardRef}
                  ref={answerRef}
                  m={m}
                  locale={locale}
                />

                <div className={`decision-area${offersMove ? " has-move" : ""}`} ref={decisionAreaRef}>
                  {!revealed ? (
                    <button type="button" className="button button-primary reveal-button" aria-keyshortcuts="Space" onClick={showAnswer}>
                      {m.session.reveal} <kbd>{m.session.spaceKey}</kbd>
                    </button>
                  ) : (
                    <>
                      <div className="decision-buttons">
                        {card.offersMissed ? (
                          <button type="button" className="button button-secondary" aria-keyshortcuts="1" onClick={() => choose("missed")}>
                            {m.decisions.missed}
                            <kbd>1</kbd>
                          </button>
                        ) : null}
                        {/* Whether a mastered card still is: here moving it to Study is one of the answers. */}
                        {card.isReview ? (
                          <button type="button" className="button button-secondary" aria-keyshortcuts="2" onClick={() => choose("secondary")}>
                            {m.decisions.moveToStudy}
                            <kbd>2</kbd>
                          </button>
                        ) : null}
                        <button type="button" className="button button-primary" aria-keyshortcuts="Space" onClick={() => choose("primary")}>
                          {primaryLabel}
                          <kbd>{m.session.spaceKey}</kbd>
                        </button>
                      </div>
                      {offersMove ? (
                        <button type="button" className="move-button" aria-keyshortcuts="2" onClick={() => choose("secondary")}>
                          <AppIcon name="study" />
                          {m.decisions.moveToStudy}
                          <kbd>2</kbd>
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              </>
            ) : session?.completed ? (
              <>
              {promptBanner}
              <SessionSummary
                view={activeView}
                tally={session.tally}
                onRestart={startNewSession}
                onChangeView={changeView}
                studyRemaining={counts.study}
                suggestedPack={
                  activeView === "study" && suggestionEligible
                    ? suggestedPack
                    : null
                }
                suggestedPackUnitCount={
                  suggestedPack ? packUnitCounts[suggestedPack.id] ?? 0 : 0
                }
                onSuggestPack={(pack) => requestOpenPack(pack)}
                packsOpen={packsOpen}
                packsOpening={packTriggerOpening}
                onOpenPacks={requestPacksFromTrigger}
                m={m}
                locale={locale}
              />
              </>
            ) : (
              <EmptyState
                view={activeView}
                filtered={hasFilters}
                onClear={resetFilters}
                onChangeView={changeView}
                packsOpen={packsOpen}
                packsOpening={packTriggerOpening}
                onOpenPacks={requestPacksFromTrigger}
                m={m}
              />
            )}
          </section>
        </main>
        </div>

        <CardPackDialogs
          packs={packs}
          packUnitCounts={packUnitCounts}
          openPackIds={openPackIdSet}
          panelOpen={packsOpen}
          packToConfirm={packToConfirm}
          packOpening={packOpening}
          openedOutsideStudy={openedOutsideStudy}
          resetOpen={resetConfirmOpen}
          resetting={resetting}
          authenticated={user !== null}
          onClosePanel={() => setPacksOpen(false)}
          onRequestOpen={requestOpenPack}
          onCancelOpen={() => {
            if (!packOpening) setPackToConfirm(null);
          }}
          onConfirmOpen={confirmOpenPack}
          onGoToStudy={() => {
            setPacksOpen(false);
            changeView("study");
          }}
          onRequestReset={() => {
            setPacksOpen(false);
            setResetConfirmOpen(true);
          }}
          onCancelReset={() => setResetConfirmOpen(false)}
          onConfirmReset={() => void confirmReset()}
          m={m}
          locale={locale}
        />

        {filterSheetOpen ? (
          <Modal
            className="sheet"
            labelledBy="filter-title"
            onDismiss={closeFilterSheet}
          >
            <div className="modal-heading">
              <h2 id="filter-title">{m.filters.sheetTitle}</h2>
              <button type="button" aria-label={m.filters.sheetCloseAria} onClick={closeFilterSheet}><AppIcon name="close" /></button>
            </div>
            <label>
              {m.filters.topicLabel}
              <select
                value={draftFilters.topic}
                onChange={(event) => setDraftFilters((value) => ({ ...value, topic: event.target.value }))}
              >
                <option value="all">{m.filters.allTopics}</option>
                {topics.map((topic) => (
                  <option value={topic} key={topic}>{topicDisplayLabel(locale, topic)}</option>
                ))}
              </select>
            </label>
            <label>
              {m.filters.typeLabel}
              <select
                value={draftFilters.type}
                onChange={(event) =>
                  setDraftFilters((value) => ({ ...value, type: event.target.value as Filters["type"] }))
                }
              >
                <option value="all">{m.filters.allTypes}</option>
                {(Object.keys(m.cardTypes) as CardType[]).map((type) => (
                  <option value={type} key={type}>{m.cardTypes[type]}</option>
                ))}
              </select>
            </label>
            <button type="button" className="button button-primary" onClick={() => {
              setFilters(draftFilters);
              closeFilterSheet();
            }}>
              {m.filters.apply}
            </button>
            <button type="button" className="text-button" onClick={() => setDraftFilters(EMPTY_FILTERS)}>
              {m.filters.clear}
            </button>
          </Modal>
        ) : null}

        {helpOpen ? (
          <Modal
            className="help-dialog"
            labelledBy="help-title"
            onDismiss={closeHelp}
            returnFocus={accountButtonRef}
          >
            <div className="modal-heading">
              <h2 id="help-title">{m.help.title}</h2>
              <button type="button" aria-label={m.help.closeAria} onClick={closeHelp}><AppIcon name="close" /></button>
            </div>

            <ol className="help-steps">
              {[...Object.values(m.help.steps), m.help.swiping].map((step) => (
                <li key={step.title}>
                  <strong>{step.title}</strong>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>

            <div className="help-details">
              <p>{m.help.detailsFlow}</p>
              <p>
                {m.help.properNames.before}
                <span className="proper-name">{m.help.properNames.highlight}</span>
                {m.help.properNames.after}
              </p>
              <p>{m.help.detailsAccount}</p>
            </div>
          </Modal>
        ) : null}

        {/* Signing in from the install steps covers them, then returns to them. */}
        {promptDialog && !loginOpen ? (
          <Suspense fallback={null}>
            <PromptDialogs
              dialog={promptDialog}
              locale={locale}
              installKind={prompts.install.kind}
              signedIn={user !== null}
              guestCardCount={
                firebaseConfigured && user === null
                  ? new Set(Object.values(progress).map((entry) => entry.cardId)).size
                  : 0
              }
              onClose={() => setPromptDialog(null)}
              onSignIn={() => setLoginOpen(true)}
              onRemindersHandled={() => prompts.closePrompt("reminders")}
            />
          </Suspense>
        ) : null}

        {loginOpen ? (
          <Suspense fallback={null}>
            <SignInDialog
              locale={locale}
              firebaseConfigured={firebaseConfigured}
              firebaseReady={firebaseReady}
              onGoogle={(guest) => {
                void signIn(guest);
                setLoginOpen(false);
              }}
              onClose={closeLogin}
              returnFocus={accountButtonRef}
            />
          </Suspense>
        ) : null}

        {accountSettingsOpen && user ? (
          <Suspense fallback={null}>
            <AccountSettingsDialog
              user={user}
              locale={locale}
              deleteAccount={deleteAccount}
              onClose={closeAccountSettings}
              returnFocus={accountButtonRef}
            />
          </Suspense>
        ) : null}

        {voiceOpen ? (
          <Modal
            className="voice-dialog"
            labelledBy="voice-title"
            onDismiss={closeVoice}
            returnFocus={accountButtonRef}
          >
            <div className="modal-heading">
              <h2 id="voice-title">{m.voice.title}</h2>
              <button type="button" aria-label={m.voice.closeAria} onClick={closeVoice}><AppIcon name="close" /></button>
            </div>
            <label className="voice-mute">
              <input
                type="checkbox"
                checked={speechMuted}
                onChange={(event) => changeSpeechMuted(event.target.checked)}
              />
              <span>{m.voice.muteToggle}</span>
            </label>
            {voiceOptions.length > 0 ? (
              <label className="voice-select-label">
                {m.voice.label}
                <select
                  value={preferredVoice}
                  onChange={(event) => {
                    const uri = event.target.value;
                    setPreferredVoice(uri || null);
                    setPreferredVoiceState(uri);
                    speakChinese(VOICE_SAMPLE_TEXT);
                  }}
                >
                  <option value="">{m.voice.defaultOption}</option>
                  {voiceOptions.map((option) => (
                    <option key={option.uri} value={option.uri}>
                      {option.name} ({option.lang})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="voice-empty">{m.voice.empty}</p>
            )}
            <button
              type="button"
              className="text-button"
              aria-expanded={voiceInstructionsOpen}
              onClick={() => setVoiceInstructionsOpen((value) => !value)}
            >
              {m.voice.instructionsToggle}
            </button>
            {voiceInstructionsOpen ? (
              <div className="voice-instructions">
                <h3>{m.voice.instructionsTitle}</h3>
                {m.voice.instructions.map(({ platform, body }) => (
                  <div key={platform} className="voice-instruction">
                    <strong>{platform}</strong>
                    <p>{body}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </Modal>
        ) : null}

        <div className="sr-only" aria-live="polite" hidden={panelOpen}>
          {queueReady && session && card
            ? m.session.progressLabel(session.index + 1, session.queue.length)
            : ""}
        </div>
      </div>
    </div>
  );
}

interface EmptyStateProps {
  view: StudyView;
  filtered: boolean;
  onClear: () => void;
  onChangeView: (view: StudyView) => void;
  packsOpen: boolean;
  packsOpening: boolean;
  onOpenPacks: () => void;
  m: Messages;
}

interface PacksButtonProps {
  open: boolean;
  opening: boolean;
  onClick: () => void;
  m: Messages;
}

function PacksButton({ open, opening, onClick, m }: PacksButtonProps) {
  return (
    <button
      type="button"
      className={`button pack-trigger${opening ? " is-opening" : ""}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={opening}
      onClick={onClick}
    >
      <AppIcon name="packs" />
      {m.packs.button}
    </button>
  );
}

function EmptyState({
  view,
  filtered,
  onClear,
  onChangeView,
  packsOpen,
  packsOpening,
  onOpenPacks,
  m,
}: EmptyStateProps) {
  if (filtered) {
    return (
      <div className="empty-state">
        <span aria-hidden="true">空</span>
        <h2>{m.empty.filteredTitle}</h2>
        <button type="button" className="button button-primary" onClick={onClear}>{m.filters.clear}</button>
      </div>
    );
  }
  if (view === "study") {
    return (
      <div className="empty-state">
        <span aria-hidden="true">完</span>
        <h2>{m.empty.studyTitle}</h2>
        <p>{m.empty.studyBody}</p>
        <div className="empty-actions">
          <button type="button" className="button button-secondary" onClick={() => onChangeView("mastered")}>{m.empty.viewMastered}</button>
          <PacksButton open={packsOpen} opening={packsOpening} onClick={onOpenPacks} m={m} />
        </div>
      </div>
    );
  }
  if (view === "favorites") {
    return (
      <div className="empty-state">
        <span aria-hidden="true">★</span>
        <h2>{m.empty.favoritesTitle}</h2>
        <p>{m.empty.favoritesBody}</p>
        <button
          type="button"
          className="button button-primary"
          onClick={() => onChangeView("study")}
        >
          {m.nav.goToStudy}
        </button>
      </div>
    );
  }
  return (
    <div className="empty-state">
      <span aria-hidden="true">熟</span>
      <h2>{m.empty.masteredTitle}</h2>
      <button type="button" className="button button-primary" onClick={() => onChangeView("study")}>{m.nav.goToStudy}</button>
    </div>
  );
}

interface SessionSummaryProps {
  view: StudyView;
  tally: SessionTally;
  onRestart: () => void;
  onChangeView: (view: StudyView) => void;
  studyRemaining: number;
  suggestedPack: CardPack | null;
  suggestedPackUnitCount: number;
  onSuggestPack: (pack: CardPack) => void;
  packsOpen: boolean;
  packsOpening: boolean;
  onOpenPacks: () => void;
  m: Messages;
  locale: Locale;
}

function SessionSummary({
  view,
  tally,
  onRestart,
  onChangeView,
  studyRemaining,
  suggestedPack,
  suggestedPackUnitCount,
  onSuggestPack,
  packsOpen,
  packsOpening,
  onOpenPacks,
  m,
  locale,
}: SessionSummaryProps) {
  const secondaryView: StudyView = view === "study" ? "mastered" : "study";
  const secondaryLabel = view === "study" ? m.empty.viewMastered : m.nav.goToStudy;

  return (
    <div className="summary-card">
      <span className="summary-mark" lang="zh-Hans" aria-hidden="true">好</span>
      <p className="eyebrow">{m.summary.eyebrow}</p>
      <h2>{m.summary.title(view)}</h2>
      <div className="summary-stats">
        {view === "study" ? (
          <>
            <p><strong>{tally.primary}</strong><span>{m.summary.studyPrimary(tally.primary)}</span></p>
            <p><strong>{tally.secondary}</strong><span>{m.summary.studySecondary(tally.secondary)}</span></p>
            <p><strong>{tally.skipped}</strong><span>{m.summary.skipped(tally.skipped)}</span></p>
            {tally.reviewed > 0 ? (
              <p><strong>{tally.reviewed}</strong><span>{m.summary.reviewed(tally.reviewed)}</span></p>
            ) : null}
          </>
        ) : view === "favorites" ? (
          <p>
            <strong>{tally.primary + tally.secondary}</strong>
            <span>{m.summary.favoritesPracticed(tally.primary + tally.secondary)}</span>
          </p>
        ) : (
          <>
            <p><strong>{tally.primary}</strong><span>{m.summary.masteredPrimary(tally.primary)}</span></p>
            <p><strong>{tally.secondary}</strong><span>{m.summary.masteredSecondary(tally.secondary)}</span></p>
          </>
        )}
      </div>
      {view === "study" && studyRemaining > 0 ? (
        <p className="summary-remaining">
          {m.summary.studyRemaining(studyRemaining)}.
        </p>
      ) : null}
      {view === "study" && suggestedPack ? (
        <article className="pack-suggestion">
          <CardPackBooster
            pack={suggestedPack}
            compact
          />
          <div className="pack-suggestion__copy">
            <p className="eyebrow">{m.summary.suggestionEyebrow}</p>
            <h3>{localized(suggestedPack.title, locale)}</h3>
            <p>{localized(suggestedPack.description, locale)}</p>
            <p className="pack-status">{m.packs.cardCount(suggestedPackUnitCount)}</p>
            <div className="summary-actions">
              <button
                type="button"
                className="button button-primary"
                onClick={() => onSuggestPack(suggestedPack)}
              >
                {m.summary.openPack(localized(suggestedPack.title, locale))}
              </button>
              <PacksButton open={packsOpen} opening={packsOpening} onClick={onOpenPacks} m={m} />
            </div>
          </div>
        </article>
      ) : null}
      <div className="summary-actions">
        {view !== "study" || studyRemaining > 0 ? (
          <button type="button" className="button button-primary" onClick={onRestart}>
            {m.summary.restart(view)}
          </button>
        ) : null}
        <button
          type="button"
          className="button button-secondary"
          onClick={() => onChangeView(secondaryView)}
        >
          {secondaryLabel}
        </button>
      </div>
    </div>
  );
}

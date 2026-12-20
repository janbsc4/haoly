import { AppIcon } from "./AppIcon";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { CHAT_MAX_MESSAGE, type TutorReply } from "../../shared/chat";
import type { Flashcard, Locale, ProgressMap } from "../types";
import { guestMessagesRemaining, sendConversation } from "../lib/chatClient";
import { chatMessages } from "../lib/chatMessages";
import { topicDisplayLabel } from "../lib/messages";
import {
  chatAutoplayEnabled,
  setChatAutoplayEnabled,
  speakChinese,
  speechSupported,
} from "../lib/speech";
import {
  conversationMessages,
  conversationProgress,
  readConversation,
  saveConversation,
} from "../lib/conversation";
import { rubyReadings } from "../lib/pinyinRuby";
import "../styles/conversation.css";

const keyboardGuideUrls = {
  windows: "https://support.microsoft.com/en-us/windows/hardware/input-devices/microsoft-simplified-chinese-ime",
  mac: "https://support.apple.com/guide/chinese-input-method/set-up-the-input-source-cim6023ab944/mac",
  iphone: "https://support.apple.com/guide/iphone/iph73b71eb/ios",
  android: "https://support.google.com/gboard/answer/7068494",
};

// Shows Léi's own pinyin under each character. When the pinyin does not line
// up with the characters one to one, it appears as a line below instead.
function chineseWithPinyin(chinese: string, pinyin: string) {
  const readings = rubyReadings(chinese, pinyin);
  if (!readings) {
    return (
      <>
        {chinese}
        <span className="chat-pinyin-line" lang="zh-Latn">{pinyin}</span>
      </>
    );
  }
  let next = 0;
  return Array.from(chinese).map((character, index) =>
    /\p{Script=Han}/u.test(character) ? (
      <ruby key={index} className="chat-ruby">
        {character}<rt lang="zh-Latn" aria-hidden="true">{readings[next++]}</rt>
      </ruby>
    ) : (
      <span key={index}>{character}</span>
    ),
  );
}

function naturalnessExplanation(
  explanation: string,
  level: "natural" | "mostly_natural" | "needs_work",
  fallback: Record<"natural" | "mostly_natural" | "needs_work", string>,
) {
  const latinWords = explanation.match(/\p{Script=Latin}+/gu)?.length ?? 0;
  const hanziCount = explanation.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latinCount = explanation.match(/\p{Script=Latin}/gu)?.length ?? 0;
  return hanziCount > 0 && (latinWords < 2 || hanziCount > latinCount)
    ? fallback[level]
    : explanation;
}

function revealInTranscript(transcript: HTMLElement | null, element: HTMLElement | null) {
  if (!element || !transcript) return;
  const panel = element.getBoundingClientRect();
  const viewport = transcript.getBoundingClientRect();
  const space = viewport.height - 24;
  const offset = panel.height > space
    ? panel.top - viewport.top - 12
    : Math.max(0, panel.bottom - viewport.bottom + 12);
  if (offset > 0) transcript.scrollTop += offset;
}

type Aid = "meaning" | "hint";

function fitReplyInput(input: HTMLTextAreaElement | null) {
  if (!input) return;
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}

interface ChatTurnProps {
  index: number;
  user: string;
  reply: TutorReply;
  showUser: boolean;
  pinyinShown: boolean;
  openAid: Aid | null;
  listenUnavailable: string | undefined;
  locale: Locale;
  transcriptRef: RefObject<HTMLDivElement | null>;
  onTogglePinyin: (index: number) => void;
  onToggleAid: (index: number, aid: Aid) => void;
}

// Memoized so typing a reply re-renders only the composer, not every past turn.
const ChatTurn = memo(function ChatTurn({
  index,
  user,
  reply,
  showUser,
  pinyinShown,
  openAid,
  listenUnavailable,
  locale,
  transcriptRef,
  onTogglePinyin,
  onToggleAid,
}: ChatTurnProps) {
  const m = chatMessages[locale];
  return (
    <div className="chat-turn">
      {showUser && (
        <div className="chat-learner">
          <p className="chat-user" dir="auto">
            {user}
          </p>
          {reply.naturalness && (
            <details
              className="chat-naturalness"
              data-level={reply.naturalness.level}
              onToggle={(event) => {
                if (event.currentTarget.open) revealInTranscript(transcriptRef.current, event.currentTarget);
              }}
            >
              <summary>
                <span className="chat-disclosure-icon" aria-hidden="true" />
                <span className="chat-naturalness-meter" aria-hidden="true">
                  <span /><span /><span />
                </span>
                <span>{m.naturalnessLevels[reply.naturalness.level]}</span>
              </summary>
              <p>{naturalnessExplanation(reply.naturalness.explanation, reply.naturalness.level, m.naturalnessFallback)}</p>
              {reply.naturalness.betterChinese && (
                <div className="chat-better-sentence">
                  <strong>{m.betterSentence}</strong>
                  <p lang="zh-CN">{reply.naturalness.betterChinese}</p>
                </div>
              )}
            </details>
          )}
        </div>
      )}
      <div className="chat-reply-row">
      <span className="chat-avatar" lang="zh-CN" aria-hidden="true">雷</span>
      <article className="chat-reply" aria-label="Léi">
        {reply.kind === "explanation" ? (
          <p className="chat-explanation" lang={locale}>{reply.explanation}</p>
        ) : (
          <>
            <div className="chat-reply-line">
              <p className="chat-chinese" lang="zh-CN">
                {pinyinShown
                  ? chineseWithPinyin(reply.chinese, reply.pinyin)
                  : reply.chinese}
              </p>
            </div>
            {reply.feedback && !reply.naturalness && (
              <div className="chat-correction">
                <strong>{m.correction}</strong>
                <p>{reply.feedback}</p>
              </div>
            )}
            <div className="chat-aids">
              <button
                type="button"
                className="chat-listen"
                aria-label={m.listen}
                disabled={Boolean(listenUnavailable)}
                title={listenUnavailable ?? m.listen}
                onClick={() => speakChinese(reply.chinese)}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M8 5.5a1 1 0 0 1 1.53-.85l10 6.5a1 1 0 0 1 0 1.7l-10 6.5A1 1 0 0 1 8 18.5v-13Z" />
                </svg>
              </button>
              <button
                type="button"
                className="chat-pinyin-toggle"
                aria-label={pinyinShown ? m.hidePinyin : m.showPinyin}
                aria-expanded={pinyinShown}
                onClick={() => onTogglePinyin(index)}
              >
                Pinyin
              </button>
              <button
                type="button"
                className="chat-aid-toggle"
                aria-expanded={openAid === "meaning"}
                aria-controls={
                  openAid === "meaning"
                    ? `chat-aid-${index}`
                    : undefined
                }
                onClick={() => onToggleAid(index, "meaning")}
              >
                {m.meaning}
              </button>
              <button
                type="button"
                className="chat-aid-toggle"
                title={m.hint}
                aria-expanded={openAid === "hint"}
                aria-controls={
                  openAid === "hint"
                    ? `chat-aid-${index}`
                    : undefined
                }
                onClick={() => onToggleAid(index, "hint")}
              >
                {m.hintShort}
              </button>
            </div>
            {openAid && (
              <p className="chat-aid-panel" id={`chat-aid-${index}`}>
                {openAid === "meaning"
                  ? reply.meaning
                  : reply.hint}
              </p>
            )}
          </>
        )}
      </article>
      </div>
    </div>
  );
});

interface Props {
  cards: Flashcard[];
  progress: ProgressMap;
  locale: Locale;
  owner: string | null;
  configured: boolean;
  muted?: boolean;
  onSignIn: () => void;
  onReviewCard: (id: string) => void;
}

export default function Conversation({
  cards,
  progress,
  locale,
  owner,
  configured,
  muted = false,
  onSignIn,
  onReviewCard,
}: Props) {
  const m = chatMessages[locale];
  const ownerKey = owner ?? "guest";
  const listenUnavailable = !speechSupported()
    ? m.speechUnavailable
    : muted
      ? m.speechMuted
      : undefined;
  const [session, setSession] = useState(() =>
    readConversation(ownerKey, locale),
  );
  const [draft, setDraft] = useState("");
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsVerification, setNeedsVerification] = useState(false);
  const [verificationNote, setVerificationNote] = useState("");
  const [storageFailed, setStorageFailed] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(() =>
    owner ? null : guestMessagesRemaining(),
  );
  const [confirmClear, setConfirmClear] = useState(false);
  const [autoplay, setAutoplay] = useState(chatAutoplayEnabled);
  const [keyboardHelpOpen, setKeyboardHelpOpen] = useState(false);
  const [revealedPinyin, setRevealedPinyin] = useState<Set<number>>(new Set());
  const [openAid, setOpenAid] = useState<Record<number, Aid | null>>({});
  const mainRef = useRef<HTMLElement>(null);
  const optionsRef = useRef<HTMLDetailsElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const keyboardHelpRef = useRef<HTMLDivElement>(null);
  const lastOpenedAid = useRef<number | null>(null);
  const mounted = useRef(false);
  const sending = useRef(false);
  const snapshot = useMemo(
    () => conversationProgress(cards, progress),
    [cards, progress],
  );
  const topics = useMemo(() => {
    const studiedIds = new Set(snapshot.map((entry) => entry.cardId));
    return [...new Set(cards.filter((card) => studiedIds.has(card.id)).map((card) => card.tema))];
  }, [cards, snapshot]);
  const practiced = useMemo(
    () => [...new Set(session.turns.flatMap((turn) => turn.reply.practicedCardIds))],
    [session.turns],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const transcript = transcriptRef.current;
    if (transcript) transcript.scrollTop = session.turns.length || busy || error ? transcript.scrollHeight : 0;
  }, [session.turns.length, busy, error]);
  useEffect(() => {
    const viewport = window.visualViewport;
    const appFrame = mainRef.current?.closest<HTMLElement>(".app-frame");
    if (!viewport || !appFrame) return;
    // iOS resizes the visual viewport, rather than 100dvh, for the keyboard.
    let frame = 0;
    let settle = 0;
    const sync = () => {
      const transcript = transcriptRef.current;
      const atBottom = transcript && transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 24;
      appFrame.style.setProperty("--chat-viewport-height", `${viewport.height}px`);
      appFrame.style.setProperty("--chat-viewport-top", `${viewport.offsetTop}px`);
      fitReplyInput(inputRef.current);
      if (atBottom) transcript.scrollTop = transcript.scrollHeight;
    };
    // Safari can skip the final event of the keyboard animation, which leaves the
    // shell offset by the keyboard height, so sync once more after it settles.
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
      clearTimeout(settle);
      settle = window.setTimeout(sync, 400);
    };
    sync();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    document.addEventListener("focusout", resize);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      document.removeEventListener("focusout", resize);
      appFrame.style.removeProperty("--chat-viewport-height");
      appFrame.style.removeProperty("--chat-viewport-top");
    };
  }, []);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      const options = optionsRef.current;
      if (options && event.target instanceof Node && !options.contains(event.target)) {
        options.open = false;
        setKeyboardHelpOpen(false);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  useLayoutEffect(() => {
    fitReplyInput(inputRef.current);
  }, [draft, session.turns.length]);
  useLayoutEffect(() => {
    const index = lastOpenedAid.current;
    if (index === null || !openAid[index]) return;
    revealInTranscript(
      transcriptRef.current,
      document.getElementById(`chat-aid-${index}`),
    );
    lastOpenedAid.current = null;
  }, [openAid]);
  useEffect(() => {
    if (keyboardHelpOpen)
      revealInTranscript(
        optionsRef.current?.querySelector<HTMLElement>(".chat-options-panel") ??
          null,
        keyboardHelpRef.current,
      );
  }, [keyboardHelpOpen]);

  useEffect(() => {
    if (confirmClear && transcriptRef.current)
      transcriptRef.current.scrollTop = 0;
  }, [confirmClear]);

  function dismissKeyboardHelp() {
    setKeyboardHelpOpen(false);
    optionsRef.current?.querySelector<HTMLButtonElement>(".chat-keyboard-toggle")?.focus();
  }

  async function send(message: string) {
    const content = message.trim();
    if (!content || sending.current || (!owner && remaining === 0)) return;
    if (!navigator.onLine) {
      setError(m.offline);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    setNeedsVerification(false);
    setVerificationNote("");
    const showUserMessage = session.turns.length > 0 || content !== m.startMessage;
    setPendingMessage(showUserMessage ? content : null);
    setDraft("");
    try {
      const result = await sendConversation({
        sessionId: session.sessionId,
        locale,
        topic: session.topic,
        progress: snapshot,
        messages: conversationMessages(session.turns, content),
      });
      if (!mounted.current) return;
      const next = {
        ...session,
        model: result.model,
        turns: [...session.turns, { user: content, reply: result.reply }].slice(
          -12,
        ),
        targetCardIds: result.targetCardIds,
      };
      setSession(next);
      setOpenAid({});
      setStorageFailed(!saveConversation(ownerKey, locale, next));
      setRemaining(result.remaining);
      setDraft("");
      if (result.reply.kind !== "explanation" && autoplay && !muted && speechSupported()) {
        speakChinese(result.reply.chinese);
      }
    } catch (cause) {
      if (!mounted.current) return;
      if (showUserMessage) setDraft(content);
      const timedOut =
        cause !== null &&
        typeof cause === "object" &&
        "name" in cause &&
        cause.name === "TimeoutError";
      const code =
        cause && typeof cause === "object" && "code" in cause ? cause.code : "";
      if (cause && typeof cause === "object" && "remaining" in cause &&
        typeof cause.remaining === "number" && Number.isSafeInteger(cause.remaining))
        setRemaining(cause.remaining);
      if (code === "chat/guest-exhausted") setRemaining(0);
      if (code === "chat/email-unverified") setNeedsVerification(true);
      setError(
        !navigator.onLine
          ? m.offline
          : code === "chat/guest-exhausted"
            ? m.guestExhausted
            : code === "chat/email-unverified"
              ? m.emailUnverified
            : timedOut || code === "chat/deadline-exceeded"
              ? m.timeout
              : code === "chat/resource-exhausted"
                ? m.quota
                : code === "chat/unauthenticated"
                  ? m.auth
                  : m.error,
      );
    } finally {
      sending.current = false;
      if (mounted.current) {
        setPendingMessage(null);
        setBusy(false);
        window.setTimeout(() => inputRef.current?.focus(), 0);
      }
    }
  }

  async function resendVerification() {
    setVerificationNote("");
    try {
      const { resendVerification: resend } = await import("../lib/accountAuth");
      await resend(locale);
      setVerificationNote(m.verificationSent);
    } catch {
      setVerificationNote(m.verificationFailed);
    }
  }

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(draft);
  }

  function clear() {
    const empty = {
      version: 1 as const,
      sessionId: crypto.randomUUID(),
      model: session.model,
      topic: "",
      turns: [],
      targetCardIds: [],
    };
    setSession(empty);
    setStorageFailed(!saveConversation(ownerKey, locale, empty));
    setDraft("");
    setError("");
    setConfirmClear(false);
    setRevealedPinyin(new Set());
    setOpenAid({});
  }

  const toggleAid = useCallback((index: number, aid: Aid) => {
    const opening = openAid[index] !== aid;
    lastOpenedAid.current = opening ? index : null;
    setOpenAid((current) => ({ ...current, [index]: opening ? aid : null }));
  }, [openAid]);

  function toggleAutoplay() {
    const next = !autoplay;
    setAutoplay(next);
    setChatAutoplayEnabled(next);
  }

  const togglePinyin = useCallback((index: number) => {
    setRevealedPinyin((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }, []);

  function cardButtons(ids: string[]) {
    return cards
      .filter((card) => ids.includes(card.id))
      .map((card) => (
        <button
          className="chat-word"
          type="button"
          key={card.id}
          onClick={() => onReviewCard(card.id)}
        >
          <span lang="zh-CN">{card.hanzi}</span>
          <small>{card.pinyin}</small>
        </button>
      ));
  }

  return (
    <main ref={mainRef} className="conversation" aria-label={m.title}>
      <header className="chat-heading">
        <div className="chat-identity">
          <span className="chat-seal" lang="zh-CN" aria-hidden="true">
            雷
          </span>
          <div>
            <h1>
              <span className="chat-title-full">{m.title}</span>
              <span className="chat-title-short">Léi</span>
            </h1>
            <p><span className="chat-title-full">{m.subtitle}</span><span className="chat-title-short">{m.practiceLabel}</span></p>
          </div>
        </div>
        <div className="chat-header-tools">
          {configured && (
            <button
              type="button"
              className="chat-autoplay"
              aria-label={m.autoplay}
              aria-pressed={autoplay}
              disabled={Boolean(listenUnavailable)}
              title={listenUnavailable ?? m.autoplay}
              onClick={toggleAutoplay}
            >
              <AppIcon name="sound" />
              <span aria-hidden="true">Auto</span>
              <span className="chat-autoplay-dot" aria-hidden="true" />
            </button>
          )}
          {session.turns.length > 0 && (
            <button
              className="chat-new"
              type="button"
              aria-label={m.newChat}
              title={m.newChat}
              disabled={busy}
              onClick={() => setConfirmClear(true)}
            >
              <AppIcon name="newChat" />
            </button>
          )}
          <details
            className="chat-options"
            ref={optionsRef}
            onToggle={(event) => {
              if (!event.currentTarget.open) setKeyboardHelpOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                if (keyboardHelpOpen) {
                  dismissKeyboardHelp();
                } else {
                  event.currentTarget.open = false;
                  event.currentTarget.querySelector("summary")?.focus();
                }
              }
            }}
          >
            <summary aria-label={m.settings} title={m.settings}>
              <svg
                className="app-icon"
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </summary>
            <div className="chat-options-panel">
              <h2>{m.settings}</h2>
              <details className="chat-privacy">
                <summary>
                  <span className="chat-disclosure-icon" aria-hidden="true" />
                  {m.privacyTitle}
                </summary>
                <p>{m.privacy}</p>
              </details>
              {configured && (
                <>
                  {practiced.length > 0 && (
                    <details className="chat-recap">
                      <summary>
                        <span
                          className="chat-disclosure-icon"
                          aria-hidden="true"
                        />
                        {m.recap} · {practiced.length}
                      </summary>
                      <p>{m.recapNote}</p>
                      <div>{cardButtons(practiced)}</div>
                    </details>
                  )}
                  <div className="chat-keyboard-help">
                    <button
                      type="button"
                      className="chat-keyboard-toggle"
                      aria-expanded={keyboardHelpOpen}
                      aria-controls={
                        keyboardHelpOpen ? "chat-keyboard-guide" : undefined
                      }
                      onClick={() => setKeyboardHelpOpen((open) => !open)}
                    >
                      <span
                        className="chat-disclosure-icon"
                        aria-hidden="true"
                      />
                      {m.keyboardHelp.title}
                    </button>
                    {keyboardHelpOpen && (
                      <div
                        className="chat-keyboard-guide"
                        id="chat-keyboard-guide"
                        ref={keyboardHelpRef}
                      >
                        <button
                          type="button"
                          className="chat-keyboard-close"
                          aria-label={m.keyboardHelp.close}
                          title={m.keyboardHelp.close}
                          onClick={dismissKeyboardHelp}
                        >
                          <AppIcon name="close" />
                        </button>
                        <p>{m.keyboardHelp.intro}</p>
                        <div className="chat-keyboard-platforms">
                          {(
                            [
                              [
                                "Windows",
                                m.keyboardHelp.windows,
                                keyboardGuideUrls.windows,
                              ],
                              [
                                "Mac",
                                m.keyboardHelp.mac,
                                keyboardGuideUrls.mac,
                              ],
                              [
                                "iPhone / iPad",
                                m.keyboardHelp.iphone,
                                keyboardGuideUrls.iphone,
                              ],
                              [
                                "Android (Gboard)",
                                m.keyboardHelp.android,
                                keyboardGuideUrls.android,
                              ],
                            ] as const
                          ).map(([platform, instructions, url]) => (
                            <section key={platform}>
                              <h3>{platform}</h3>
                              <p>{instructions}</p>
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {m.keyboardHelp.official}
                              </a>
                            </section>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </details>
        </div>
      </header>

      {!configured ? (
        <p className="chat-intro">{m.unavailable}</p>
      ) : (
        <>
          <div
            className="chat-transcript"
            ref={transcriptRef}
            role="log"
            aria-label={m.title}
            aria-live="polite"
            aria-relevant="additions"
          >
            {confirmClear && (
              <div
                className="chat-clear"
                role="group"
                aria-label={m.confirmClear}
              >
                <p>{m.confirmClear}</p>
                <button
                  className="button button-small"
                  type="button"
                  onClick={clear}
                >
                  {m.clear}
                </button>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setConfirmClear(false)}
                >
                  {m.cancel}
                </button>
              </div>
            )}
            {session.turns.length === 0 && (
              <div className="chat-intro chat-welcome">
                <span className="chat-welcome-character" lang="zh-CN" aria-hidden="true">聊</span>
                <h2>{m.welcome}</h2>
                <p>{m.intro}</p>
                <label className="chat-topic">
                  {m.topic}
                  <select
                    value={session.topic}
                    disabled={busy}
                    onChange={(event) =>
                      setSession({ ...session, topic: event.target.value })
                    }
                  >
                    <option value="">{m.anyTopic}</option>
                    {topics.map((topic) => (
                      <option key={topic} value={topic}>
                        {topicDisplayLabel(locale, topic)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="button button-ink"
                  type="button"
                  disabled={busy || (!owner && remaining === 0)}
                  onClick={() => void send(m.startMessage)}
                >
                  {m.start}
                  <AppIcon name="chat" />
                </button>
                {!owner && <p className="chat-welcome-note">{m.guestIntro}</p>}
                {!snapshot.length && <p className="chat-welcome-note">{m.emptyProgress}</p>}
              </div>
            )}
            {session.turns.map(({ user, reply }, index) => (
              <ChatTurn
                key={index}
                index={index}
                user={user}
                reply={reply}
                showUser={index > 0 || user !== m.startMessage}
                pinyinShown={revealedPinyin.has(index)}
                openAid={openAid[index] ?? null}
                listenUnavailable={listenUnavailable}
                locale={locale}
                transcriptRef={transcriptRef}
                onTogglePinyin={togglePinyin}
                onToggleAid={toggleAid}
              />
            ))}
            {pendingMessage !== null && (
              <div className="chat-learner">
                <p className="chat-user" dir="auto">{pendingMessage}</p>
                <div
                  className="chat-naturalness chat-naturalness--pending"
                  role="status"
                  aria-label={m.checkingNaturalness}
                >
                  <span className="sr-only">{m.checkingNaturalness}</span>
                  <span className="chat-loading-dots" aria-hidden="true">
                    <span /><span /><span />
                  </span>
                </div>
              </div>
            )}
            {busy && (
              <div className="chat-reply-row chat-pending" role="status">
                <span className="chat-avatar" lang="zh-CN" aria-hidden="true">雷</span>
                <p className="chat-reply chat-typing">
                  <span className="sr-only">{m.thinking}</span>
                  <span className="chat-loading-dots" aria-hidden="true">
                    <span /><span /><span />
                  </span>
                </p>
              </div>
            )}
            {error && (
              <p className="inline-alert" role="alert">
                {error}
              </p>
            )}
            {needsVerification && (
              <>
                <button className="button" type="button" onClick={() => void resendVerification()}>
                  {m.resendVerification}
                </button>
                {verificationNote && <p role="status">{verificationNote}</p>}
              </>
            )}
            {!owner && remaining === 0 && (
              <div className="chat-intro">
                <p>{m.guestExhausted}</p>
                <button
                  className="button button-ink"
                  type="button"
                  onClick={onSignIn}
                >
                  {m.signIn}
                </button>
              </div>
            )}
            {storageFailed && <p role="status">{m.savedError}</p>}
          </div>
          {session.turns.length > 0 && (
            <form className="chat-composer" onSubmit={submit}>
              <label className="sr-only" htmlFor="chat-reply">
                {m.input}
              </label>
              <textarea
                id="chat-reply"
                ref={inputRef}
                value={draft}
                maxLength={CHAT_MAX_MESSAGE}
                rows={1}
                // Read-only rather than disabled while sending: disabling blurs the
                // field, which closes the iOS keyboard and reflows the whole chat.
                readOnly={busy}
                disabled={!owner && remaining === 0}
                placeholder={m.placeholder}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  // Enter must still confirm characters while the Chinese IME is composing.
                  // Safari's composition-ending Enter still uses this legacy IME marker.
                  // eslint-disable-next-line @typescript-eslint/no-deprecated
                  const isComposing = event.nativeEvent.isComposing || event.keyCode === 229;
                  if (
                    event.key !== "Enter" || event.shiftKey ||
                    isComposing
                  ) return;
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }}
              />
              <button
                className="button chat-send"
                aria-label={m.send}
                title={m.send}
                type="submit"
                // Keep focus in the reply field so the keyboard stays open and the
                // button does not move out from under the tap before it registers.
                onMouseDown={(event) => event.preventDefault()}
                disabled={busy || !draft.trim() || (!owner && remaining === 0)}
              >
                <AppIcon name="send" />
              </button>
            </form>
          )}
        </>
      )}
      <footer className="chat-footer">
        {configured && remaining !== null && (
          <p className="chat-allowance">
            {remaining} {owner ? m.remaining : m.guestRemaining}
          </p>
        )}
      </footer>
    </main>
  );
}

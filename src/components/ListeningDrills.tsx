import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from "react";

import type { Flashcard, Locale, PackIdByCardId, ProgressMap } from "../types";
import {
  buildDrill,
  DRILL_KINDS,
  toneResults,
  type DrillKind,
  type DrillRound,
  type ListeningItem,
  type ToneRound,
} from "../lib/listening";
import { listeningMessages, type ListeningMessages } from "../lib/listeningMessages";
import { localizedCardContent } from "../lib/locale";
import { speakChinese, speechSupported } from "../lib/speech";
import { markTone, TONES, writePinyin, type Tone } from "../lib/tones";
import { AppIcon } from "./AppIcon";
import "../styles/listening.css";

const SLOW_RATE = 0.6;

interface ListeningDrillsProps {
  cards: Flashcard[];
  openPackIds: ReadonlySet<string>;
  packIdByCardId: PackIdByCardId;
  progress: ProgressMap;
  locale: Locale;
  muted: boolean;
  hasChineseVoice: boolean;
  onUnmute: () => void;
  onOpenVoiceSettings: () => void;
}

interface Session {
  kind: DrillKind;
  rounds: DrillRound[];
  index: number;
  /** Tones picked so far for the current round. */
  picks: Tone[];
  /** Option picked in the current round, for pinyin and meaning. */
  choice: number | null;
  /** Whether each answered round was right; one entry per answered round. */
  results: boolean[];
}

// Pitch contours on a five-level staff (Chao tone letters 55, 35, 214, 51); the neutral tone is a light dot.
const CONTOURS: Record<Exclude<Tone, 5>, string> = {
  1: "M3 5h18",
  2: "M3 13 21 5",
  3: "M3 9l7 8 11-11",
  4: "M3 4 21 20",
};

function ToneContour({ tone }: { tone: Tone }) {
  return (
    <svg className="tone-contour" viewBox="0 0 24 24" aria-hidden="true">
      {tone === 5 ? <circle cx="12" cy="13" r="2.6" /> : <path d={CONTOURS[tone]} />}
    </svg>
  );
}

export default function ListeningDrills({
  cards,
  openPackIds,
  packIdByCardId,
  progress,
  locale,
  muted,
  hasChineseVoice,
  onUnmute,
  onOpenVoiceSettings,
}: ListeningDrillsProps) {
  const t = listeningMessages[locale];
  const seenCardIds = useMemo(
    () => new Set(Object.values(progress).map((entry) => entry.cardId)),
    [progress],
  );
  const newSession = useCallback(
    (kind: DrillKind): Session => ({
      kind,
      rounds: buildDrill({ kind, cards, openPackIds, packIdByCardId, seenCardIds, locale }),
      index: 0,
      picks: [],
      choice: null,
      results: [],
    }),
    [cards, locale, openPackIds, packIdByCardId, seenCardIds],
  );
  // Built once per visit: progress or packs changing mid-round must not reshuffle the round.
  const [session, setSession] = useState(() => newSession("tones"));
  const playRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const answerRef = useRef<HTMLElement>(null);

  const round = session.rounds[session.index];
  const result = session.results[session.index];
  const answered = result !== undefined;
  const finished = session.rounds.length > 0 && session.index >= session.rounds.length;
  const supported = speechSupported();

  const play = useCallback((rate?: number) => {
    if (round) speakChinese(round.item.hanzi, { rate });
  }, [round]);

  // Each new word plays by itself, and plays again after a miss so the learner hears it knowing the answer.
  useEffect(() => {
    if (!round || muted) return;
    speakChinese(round.item.hanzi);
    playRef.current?.focus({ preventScroll: true });
  }, [round, muted]);
  useEffect(() => {
    if (result === undefined) return;
    if (!result && round && !muted) speakChinese(round.item.hanzi);
    nextRef.current?.focus({ preventScroll: true });
    // On a phone the answer opens below the fold, under the fixed Next bar.
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    answerRef.current?.scrollIntoView?.({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
    // Only a new answer should replay; muting or unmuting afterwards should not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, round]);
  // Leaving the tab stops a word mid-sentence.
  useEffect(() => () => {
    if (speechSupported()) speechSynthesis.cancel();
  }, []);

  const start = useCallback((kind: DrillKind) => setSession(newSession(kind)), [newSession]);

  const pickTone = useCallback((tone: Tone) => setSession((current) => {
    const active = current.rounds[current.index];
    if (active?.kind !== "tones" || current.results.length > current.index) return current;
    const picks = [...current.picks, tone];
    if (picks.length < active.syllables.length) return { ...current, picks };
    return { ...current, picks, results: [...current.results, toneResults(active, picks).every(Boolean)] };
  }), []);

  const undo = useCallback(() => setSession((current) =>
    current.results.length > current.index || current.picks.length === 0
      ? current
      : { ...current, picks: current.picks.slice(0, -1) }), []);

  const choose = useCallback((choice: number) => setSession((current) => {
    const active = current.rounds[current.index];
    if (!active || active.kind === "tones" || current.results.length > current.index) return current;
    return { ...current, choice, results: [...current.results, choice === active.answer] };
  }), []);

  const next = useCallback(() => setSession((current) =>
    current.results.length > current.index
      ? { ...current, index: current.index + 1, picks: [], choice: null }
      : current), []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || !round || muted) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("dialog, [role='dialog'], [role='menu'], input, select, textarea, [contenteditable='true']")) return;
      if (event.key === " " || event.key === "Enter") {
        // A focused button answers Space and Enter itself.
        if (target?.closest("button")) return;
        event.preventDefault();
        if (event.repeat) return;
        if (answered) next();
        else play();
        return;
      }
      // Holding a key would otherwise fill every remaining slot at once.
      if (answered || event.repeat) return;
      if (round.kind === "tones") {
        if (event.key === "Backspace") undo();
        else if (/^[0-5]$/.test(event.key)) pickTone((Number(event.key) || 5) as Tone);
      } else if (/^[1-9]$/.test(event.key) && Number(event.key) <= round.options.length) {
        choose(Number(event.key) - 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [answered, choose, muted, next, pickTone, play, round, undo]);

  if (!supported) {
    return (
      <section className="listening" aria-labelledby="listening-title">
        <h1 id="listening-title" className="sr-only">{t.title}</h1>
        <div className="empty-state">
          <span aria-hidden="true" lang="zh-Hans">听</span>
          <p>{t.unsupported}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="listening" aria-labelledby="listening-title">
      <h1 id="listening-title" className="sr-only">{t.title}</h1>
      <div className="listening-kinds" role="group" aria-label={t.kindsAria}>
        {DRILL_KINDS.map((kind) => (
          <button
            type="button"
            key={kind}
            className={kind === session.kind ? "is-active" : ""}
            aria-pressed={kind === session.kind}
            onClick={() => start(kind)}
          >
            {t.kinds[kind]}
          </button>
        ))}
      </div>
      <p className="listening-description">{t.description}</p>

      {!hasChineseVoice ? (
        <p className="listening-notice" role="status">
          {t.noVoice}{" "}
          <button type="button" className="text-button" onClick={onOpenVoiceSettings}>{t.voiceSettings}</button>
        </p>
      ) : null}

      {muted ? (
        <div className="empty-state">
          <span aria-hidden="true" lang="zh-Hans">听</span>
          <p>{t.muted}</p>
          <button type="button" className="button button-primary" onClick={onUnmute}>{t.unmute}</button>
        </div>
      ) : session.rounds.length === 0 ? (
        <div className="empty-state">
          <span aria-hidden="true" lang="zh-Hans">听</span>
          <p>{t.empty}</p>
        </div>
      ) : finished ? (
        <ListeningSummary session={session} onAgain={() => start(session.kind)} t={t} locale={locale} />
      ) : (
        <>
          <div className="session-progress">
            <div>
              <span>{t.progress(session.index + 1, session.rounds.length)}</span>
              <span className="direction-badge">{t.kinds[session.kind]}</span>
            </div>
            <div
              className="progress-track"
              role="progressbar"
              aria-label={t.progressAria}
              aria-valuemin={0}
              aria-valuemax={session.rounds.length}
              aria-valuenow={session.index + 1}
            >
              <span style={{ width: `${((session.index + 1) / session.rounds.length) * 100}%` }} />
            </div>
          </div>

          <article className={`study-card listening-card${answered ? " is-answered" : ""}`}>
            <div className="listening-prompt">
              <p className="eyebrow">{t.prompts[round.kind]}</p>
              <button
                type="button"
                className="listening-play"
                aria-label={t.play}
                aria-keyshortcuts="Space"
                ref={playRef}
                onClick={() => play()}
              >
                <AppIcon name="sound" />
              </button>
              <button type="button" className="text-button listening-slow" onClick={() => play(SLOW_RATE)}>
                {t.slow}
              </button>
            </div>

            {round.kind === "tones" ? (
              <ToneInput round={round} picks={session.picks} answered={answered} onPick={pickTone} onUndo={undo} t={t} />
            ) : (
              <div className={`listening-options listening-options--${round.kind}`} role="group" aria-label={t.optionsAria}>
                {round.options.map((option, index) => {
                  const state = !answered
                    ? ""
                    : index === round.answer
                      ? " is-correct"
                      : index === session.choice
                        ? " is-wrong"
                        : "";
                  return (
                    <button
                      type="button"
                      key={option}
                      className={`listening-option${state}`}
                      lang={round.kind === "pinyin" ? "zh-Latn" : locale}
                      aria-keyshortcuts={String(index + 1)}
                      disabled={answered}
                      onClick={() => choose(index)}
                    >
                      <span>{option}</span>
                      <kbd>{index + 1}</kbd>
                    </button>
                  );
                })}
              </div>
            )}

            {answered ? <ListeningAnswer round={round} t={t} locale={locale} ref={answerRef} /> : null}
          </article>

          {answered ? (
            <div className={`decision-area listening-feedback ${result ? "is-correct" : "is-wrong"}`}>
              <p aria-hidden="true">{result ? t.correct : t.wrong}</p>
              <button type="button" className="button button-primary" ref={nextRef} onClick={next}>
                {session.index + 1 === session.rounds.length ? t.finish : t.next}
                <kbd>{t.spaceKey}</kbd>
              </button>
            </div>
          ) : null}
          <p className="sr-only" role="status">{answered ? (result ? t.correct : t.wrong) : ""}</p>
        </>
      )}
    </section>
  );
}

interface ToneInputProps {
  round: ToneRound;
  picks: readonly Tone[];
  answered: boolean;
  onPick: (tone: Tone) => void;
  onUndo: () => void;
  t: ListeningMessages;
}

function ToneInput({ round, picks, answered, onPick, onUndo, t }: ToneInputProps) {
  const results = answered ? toneResults(round, picks) : [];
  return (
    <>
      <ol className="tone-slots" aria-label={t.slotsAria}>
        {round.syllables.map((syllable, index) => {
          const pick = picks[index];
          const state = answered
            ? results[index] ? " is-correct" : " is-wrong"
            : pick !== undefined ? " is-filled" : index === picks.length ? " is-current" : "";
          return (
            <li key={index} className={`tone-slot${state}`}>
              <span className="tone-slot__syllable" lang="zh-Latn">
                {pick === undefined ? syllable.base : markTone(syllable.base, pick)}
              </span>
              {pick !== undefined ? <span className="sr-only">{t.toneNames[pick - 1]}</span> : null}
              {answered && !results[index] ? (
                <span className="tone-slot__fix" lang="zh-Latn">{markTone(syllable.base, syllable.tone)}</span>
              ) : null}
            </li>
          );
        })}
      </ol>
      <div className="tone-pad">
        {TONES.map((tone) => (
          <button
            type="button"
            key={tone}
            className="tone-key"
            aria-label={t.toneNames[tone - 1]}
            aria-keyshortcuts={String(tone)}
            disabled={answered}
            onClick={() => onPick(tone)}
          >
            <ToneContour tone={tone} />
            <span aria-hidden="true">{tone === 5 ? t.neutralShort : tone}</span>
          </button>
        ))}
        <button
          type="button"
          className="tone-key tone-key--undo"
          aria-label={t.undo}
          aria-keyshortcuts="Backspace"
          disabled={answered || picks.length === 0}
          onClick={onUndo}
        >
          <span aria-hidden="true">⌫</span>
        </button>
      </div>
    </>
  );
}

interface ListeningAnswerProps {
  round: DrillRound;
  t: ListeningMessages;
  locale: Locale;
  ref: Ref<HTMLElement>;
}

function ListeningAnswer({ round, t, locale, ref }: ListeningAnswerProps) {
  const { item } = round;
  const sandhi = round.kind === "tones" && round.spoken.some((tone, index) => tone !== round.syllables[index].tone)
    ? writePinyin(round.syllables, round.spoken)
    : null;
  return (
    <section className="listening-answer" ref={ref}>
      <p className="listening-answer__hanzi" lang="zh-Hans">{item.hanzi}</p>
      <p className="listening-answer__pinyin" lang="zh-Latn">{item.pinyin}</p>
      <p className="listening-answer__meaning" lang={locale}>{localizedCardContent(item.card, locale).meaning}</p>
      {sandhi ? <p className="listening-answer__note">{t.sandhi(sandhi)}</p> : null}
    </section>
  );
}

interface ListeningSummaryProps {
  session: Session;
  onAgain: () => void;
  t: ListeningMessages;
  locale: Locale;
}

function ListeningSummary({ session, onAgain, t, locale }: ListeningSummaryProps) {
  const correct = session.results.filter(Boolean).length;
  const missed: ListeningItem[] = session.rounds
    .filter((_, index) => !session.results[index])
    .map((round) => round.item);
  return (
    <div className="summary-card listening-summary">
      <span className="summary-mark" lang="zh-Hans" aria-hidden="true">听</span>
      <p className="eyebrow">{t.summaryEyebrow}</p>
      <h2>{t.summaryTitle(correct, session.rounds.length)}</h2>
      {missed.length === 0 ? (
        <p>{t.summaryPerfect}</p>
      ) : (
        <>
          <h3 className="listening-review-title">{t.summaryReview}</h3>
          <ul className="listening-review">
            {missed.map((item) => (
              <li key={item.card.id}>
                <button
                  type="button"
                  className="speak-button"
                  aria-label={`${t.play}: ${item.hanzi}`}
                  onClick={() => speakChinese(item.hanzi)}
                >
                  <AppIcon name="sound" />
                </button>
                <span lang="zh-Hans" className="listening-review__hanzi">{item.hanzi}</span>
                <span lang="zh-Latn" className="listening-review__pinyin">{item.pinyin}</span>
                <span lang={locale}>{localizedCardContent(item.card, locale).meaning}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="summary-actions">
        <button type="button" className="button button-primary" onClick={onAgain}>{t.again}</button>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";

import type { CardPack, Flashcard, Locale, PackIdByCardId, ProgressMap, StudyDayMap, StudyUnit } from "../types";
import { localized } from "../lib/locale";
import { messages } from "../lib/messages";
import { canonicalProgressForCards } from "../lib/study";
import {
  axisTicks,
  firstRange,
  packStats,
  STATS_RANGES,
  studyStats,
  type CurvePoint,
  type PackStats,
  type StatsWeek,
} from "../lib/stats";
import { statsMessages, type StatsMessages } from "../lib/statsMessages";
import { localDay } from "../lib/studyDays";
import { AppIcon } from "./AppIcon";
import "../styles/stats.css";

interface StatsProps {
  cards: Flashcard[];
  units: StudyUnit[];
  packs: CardPack[];
  packIdByCardId: PackIdByCardId;
  openPackIds: ReadonlySet<string>;
  progress: ProgressMap;
  studyDays: StudyDayMap;
  locale: Locale;
  onBack: () => void;
}

export default function Stats({
  cards,
  units,
  packs,
  packIdByCardId,
  openPackIds,
  progress: savedProgress,
  studyDays,
  locale,
  onBack,
}: StatsProps) {
  const t = statsMessages[locale];
  // The screen shows one moment; it does not have to follow the clock.
  const [now] = useState(() => Date.now());
  const progress = useMemo(() => canonicalProgressForCards(cards, savedProgress), [cards, savedProgress]);
  const input = useMemo(
    () => ({ progress, studyDays, today: localDay(now), now }),
    [now, progress, studyDays],
  );
  // Until the learner picks one: an account's records can arrive after the screen opens.
  const [picked, setPicked] = useState<(typeof STATS_RANGES)[number] | null>(null);
  const range = useMemo(() => picked ?? firstRange(input), [input, picked]);
  const { curve, weeks, gained, estimatedBefore } = useMemo(() => studyStats(input, range), [input, range]);
  const packRows = useMemo(
    () => packStats(units, packs.map((pack) => pack.id), packIdByCardId, openPackIds, progress),
    [openPackIds, packIdByCardId, packs, progress, units],
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The menu item that opened this screen is gone, so keyboards and screen readers start here.
  useEffect(() => headingRef.current?.focus(), []);

  const { mastered, learning } = curve[curve.length - 1];
  const day = (value: string) => formatDay(value, locale);

  return (
    <main className="stats">
      <button type="button" className="stats-back" onClick={onBack}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
        {t.back}
      </button>
      <h1 ref={headingRef} tabIndex={-1}>{messages[locale].account.stats}</h1>
      {mastered + learning === 0 ? (
        <section className="stats-panel stats-empty">
          <span className="stats-seal" lang="zh-Hans" aria-hidden="true">好</span>
          <h2>{t.emptyTitle}</h2>
          <p>{t.emptyBody}</p>
          <button type="button" className="button button-primary" onClick={onBack}>
            {messages[locale].nav.goToStudy}
          </button>
        </section>
      ) : (
        <>
          <div className="stats-ranges" role="group" aria-label={t.rangeAria}>
            {STATS_RANGES.map((option) => (
              <button
                type="button"
                key={option}
                className={option === range ? "is-active" : ""}
                aria-pressed={option === range}
                onClick={() => setPicked(option)}
              >
                {t.ranges[option]}
              </button>
            ))}
          </div>

          <section className="stats-panel">
            <div className="stats-lead">
              <h2>{headline(t, { mastered, learning, gained, estimated: estimatedBefore !== null, range: t.ranges[range] })}</h2>
              <p className="stats-legend">
                <span data-series="mastered">{t.mastered}</span>
                <span data-series="learning">{t.stillLearning}</span>
              </p>
            </div>
            <CurveChart key={range} curve={curve} t={t} day={day} locale={locale} />
            {estimatedBefore ? <p className="stats-note">{t.estimated(day(estimatedBefore))}</p> : null}
          </section>

          <div className="stats-pair">
            <AnsweredChart key={`answered-${range}`} weeks={weeks} t={t} day={day} />
            <RememberedChart key={`remembered-${range}`} weeks={weeks} t={t} day={day} range={t.ranges[range]} />
          </div>

          <PackBars rows={packRows} packs={packs} t={t} locale={locale} />
        </>
      )}
    </main>
  );
}

function headline(
  t: StatsMessages,
  { mastered, learning, gained, estimated, range }: {
    mastered: number;
    learning: number;
    gained: number;
    estimated: boolean;
    range: string;
  },
): ReactNode {
  if (mastered === 0) return t.learning(learning);
  if (gained <= 0) return t.know(mastered);
  const all = gained === mastered;
  // An estimate puts cards later than they were mastered, so it cannot tell that all of them are new.
  if (all && estimated) return t.know(mastered);
  const more = estimated ? t.gainedAbout(gained) : t.gained(gained);
  return (
    <>
      {t.know(mastered)}, <em>{all ? t.gainedAll : more}</em>{" "}
      {all ? t.gainedAllRest(range) : t.gainedRest(range)}
    </>
  );
}

function formatDay(day: string, locale: Locale, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) {
  return new Intl.DateTimeFormat(locale === "es" ? "es-ES" : "en-GB", { ...options, timeZone: "UTC" }).format(
    Date.parse(day),
  );
}

// ---- Charts ----------------------------------------------------------------------------------

/** Charts are drawn at their real size, so that their text stays readable on a phone. */
function useWidth(initial: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Which item the pointer is over, or null. Fingers work too: the chart follows them while they touch it. */
function usePointed(count: number, indexAt: (x: number) => number) {
  const [pointed, setPointed] = useState<number | null>(null);
  const follow = (event: PointerEvent<SVGSVGElement>) => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setPointed(Math.max(0, Math.min(count - 1, indexAt(x))));
  };
  const leave = () => setPointed(null);
  return [
    pointed,
    { onPointerDown: follow, onPointerMove: follow, onPointerLeave: leave, onPointerCancel: leave },
  ] as const;
}

const path = (points: Array<readonly [number, number]>) =>
  points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

/** The same numbers for screen readers, which cannot follow a drawing. */
function HiddenTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: string[][] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead><tr><td />{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>
        {rows.map(([name, ...cells]) => (
          <tr key={name}><th scope="row">{name}</th>{cells.map((cell, index) => <td key={index}>{cell}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

interface ChartProps {
  t: StatsMessages;
  day: (value: string) => string;
}

function CurveChart({ curve, t, day, locale }: ChartProps & { curve: CurvePoint[]; locale: Locale }) {
  const [ref, width] = useWidth(720);
  const height = width < 480 ? 230 : 320;
  const [left, right, top, bottom] = [36, width - 44, 14, height - 28];
  const ticks = axisTicks(Math.max(...curve.map((point) => point.mastered + point.learning)));
  const highest = ticks[ticks.length - 1];
  const x = (index: number) => left + (index / (curve.length - 1)) * (right - left);
  const y = (value: number) => bottom - (value / highest) * (bottom - top);
  const [pointed, follow] = usePointed(curve.length, (at) =>
    Math.round(((at - left) / (right - left)) * (curve.length - 1)));

  const mastered = curve.map((point, index) => [x(index), y(point.mastered)] as const);
  const both = curve.map((point, index) => [x(index), y(point.mastered + point.learning)] as const);
  const last = curve[curve.length - 1];
  const shown = pointed === null ? null : curve[pointed];
  // Each number sits beside the middle of its band, but never on top of the other.
  const masteredLabel = Math.min(y(last.mastered / 2) + 6, bottom);
  const learningLabel = Math.min(y(last.mastered + last.learning / 2) + 6, masteredLabel - 20);

  return (
    <div className="stats-chart" ref={ref}>
      <svg width={width} height={height} aria-hidden="true" {...follow}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="stats-grid" x1={left} x2={right} y1={y(tick)} y2={y(tick)} />
            <text x={left - 8} y={y(tick) + 4} textAnchor="end">{tick}</text>
          </g>
        ))}
        {dateLabels(curve, locale, width < 480).map(({ index, text }) => (
          <text key={index} x={x(index)} y={height - 6} textAnchor={index === 0 ? "start" : "middle"}>{text}</text>
        ))}
        <path className="stats-area--mastered" d={`${path(mastered)}L${right} ${bottom}L${left} ${bottom}Z`} />
        <path className="stats-area--learning" d={`${path([...both, ...[...mastered].reverse()])}Z`} />
        <path className="stats-edge" d={path(mastered)} />
        {last.mastered > 0 ? <text className="stats-value" x={right + 8} y={masteredLabel}>{last.mastered}</text> : null}
        {last.learning > 0 ? <text className="stats-value" x={right + 8} y={learningLabel}>{last.learning}</text> : null}
        {shown && pointed !== null ? (
          <>
            <line className="stats-cursor" x1={x(pointed)} x2={x(pointed)} y1={top} y2={bottom} />
            <circle className="stats-dot--learning" cx={x(pointed)} cy={y(shown.mastered + shown.learning)} r="5" />
            <circle className="stats-dot--mastered" cx={x(pointed)} cy={y(shown.mastered)} r="5" />
          </>
        ) : null}
      </svg>
      {shown && pointed !== null ? (
        <p
          className="stats-tip"
          aria-hidden="true"
          style={{
            left: Math.max(80, Math.min(width - 80, x(pointed))),
            top: Math.max(76, y(shown.mastered + shown.learning) - 12),
          }}
        >
          <span><strong>{shown.mastered}</strong> {t.mastered}</span>
          <span><strong>{shown.learning}</strong> {t.stillLearning}</span>
          <span>{day(shown.day)}</span>
        </p>
      ) : null}
      <HiddenTable
        caption={t.curveAria}
        columns={[t.mastered, t.stillLearning]}
        rows={curve.map((point) => [day(point.day), String(point.mastered), String(point.learning)])}
      />
    </div>
  );
}

/** Months along a long curve, days along a short one: every week, or every other week on a phone. */
function dateLabels(curve: CurvePoint[], locale: Locale, narrow: boolean): Array<{ index: number; text: string }> {
  if (curve.length === 29) {
    return (narrow ? [0, 14, 28] : [0, 7, 14, 21, 28]).map((index) => ({ index, text: formatDay(curve[index].day, locale) }));
  }
  return curve.flatMap((point, index) =>
    index > 0 && point.day.slice(0, 7) !== curve[index - 1].day.slice(0, 7)
      ? [{ index, text: formatDay(point.day, locale, { month: "short" }) }]
      : [],
  );
}

const WEEKLY_HEIGHT = 190;

function weekName(weeks: StatsWeek[], index: number, { t, day }: ChartProps) {
  return index === weeks.length - 1 ? t.thisWeek : t.weekTo(day(weeks[index].end));
}

function WeekAxis({ weeks, from = 0, to, t, day }: ChartProps & { weeks: StatsWeek[]; from?: number; to: number }) {
  return (
    <>
      <text x={from} y={WEEKLY_HEIGHT - 4}>{day(weeks[0].end)}</text>
      <text x={to} y={WEEKLY_HEIGHT - 4} textAnchor="end">{t.thisWeek}</text>
    </>
  );
}

function AnsweredChart({ weeks, t, day }: ChartProps & { weeks: StatsWeek[] }) {
  const [ref, width] = useWidth(340);
  const slot = width / weeks.length;
  const [pointed, follow] = usePointed(weeks.length, (at) => Math.floor(at / slot));
  const index = pointed ?? weeks.length - 1;
  const bottom = WEEKLY_HEIGHT - 24;
  const highest = Math.max(...weeks.map((week) => week.answered));
  const bar = Math.min(24, slot * 0.66);
  const radius = Math.min(4, bar / 2);

  return (
    <section className="stats-panel" aria-label={t.answeredTitle}>
      <h2>{t.answeredTitle}</h2>
      {highest === 0 ? <p className="stats-waiting">{t.answeredEmpty}</p> : (
        <>
          <p><strong>{t.answered(weeks[index].answered)}</strong> {weekName(weeks, index, { t, day })}.</p>
          <div className="stats-chart" ref={ref}>
            <svg width={width} height={WEEKLY_HEIGHT} aria-hidden="true" {...follow}>
              <line className="stats-baseline" x1="0" x2={width} y1={bottom} y2={bottom} />
              {weeks.map((week, at) => {
                if (week.answered === 0) return null;
                const x = at * slot + (slot - bar) / 2;
                const y = Math.min(bottom - (week.answered / highest) * (bottom - 8), bottom - radius);
                return (
                  <path
                    key={week.end}
                    className="stats-bar"
                    opacity={pointed === null || pointed === at ? 1 : 0.4}
                    d={`M${x} ${bottom}V${y + radius}q0 ${-radius} ${radius} ${-radius}h${bar - 2 * radius}q${radius} 0 ${radius} ${radius}V${bottom}Z`}
                  />
                );
              })}
              <WeekAxis weeks={weeks} to={width} t={t} day={day} />
            </svg>
            <HiddenTable
              caption={t.answeredTitle}
              columns={[t.answeredTitle]}
              rows={weeks.map((week, at) => [weekName(weeks, at, { t, day }), String(week.answered)])}
            />
          </div>
        </>
      )}
    </section>
  );
}

function RememberedChart({ weeks, t, day, range }: ChartProps & { weeks: StatsWeek[]; range: string }) {
  const [ref, width] = useWidth(340);
  const [left, right, top, bottom] = [36, width - 24, 26, WEEKLY_HEIGHT - 24];
  const gap = (right - left) / (weeks.length - 1);
  const [pointed, follow] = usePointed(weeks.length, (at) => Math.round((at - left) / gap));
  // Weeks without enough answers leave no mark; the line goes from one known week to the next.
  const known = weeks.flatMap(({ remembered }, index) => (remembered === null ? [] : [{ index, remembered }]));
  if (known.length === 0) {
    return (
      <section className="stats-panel" aria-label={t.rememberedTitle}>
        <h2>{t.rememberedTitle}</h2>
        <p className="stats-waiting">{t.rememberedEmpty}</p>
      </section>
    );
  }

  const last = known[known.length - 1];
  const shown = pointed === null
    ? last
    : known.reduce((best, week) => (Math.abs(week.index - pointed) < Math.abs(best.index - pointed) ? week : best));
  const lowest = known.some((week) => week.remembered < 50) ? 0 : 50;
  const x = (index: number) => left + index * gap;
  const y = (share: number) => bottom - ((share - lowest) / (100 - lowest)) * (bottom - top);
  const improved = pointed === null && last.remembered > known[0].remembered;

  return (
    <section className="stats-panel" aria-label={t.rememberedTitle}>
      <h2>{t.rememberedTitle}</h2>
      <p>
        {improved ? (
          <>{t.rememberedUp(String(known[0].remembered), String(last.remembered))} {t.gainedInRange(range)}.</>
        ) : (
          <><strong>{t.remembered(String(shown.remembered))}</strong> {weekName(weeks, shown.index, { t, day })}.</>
        )}
      </p>
      <div className="stats-chart" ref={ref}>
        <svg width={width} height={WEEKLY_HEIGHT} aria-hidden="true" {...follow}>
          {[lowest, (lowest + 100) / 2, 100].map((share) => (
            <g key={share}>
              <line className="stats-grid" x1={left} x2={right} y1={y(share)} y2={y(share)} />
              <text x={left - 8} y={y(share) + 4} textAnchor="end">{share}</text>
            </g>
          ))}
          <path className="stats-line" d={path(known.map((week) => [x(week.index), y(week.remembered)] as const))} />
          <circle className="stats-dot--mastered" cx={x(shown.index)} cy={y(shown.remembered)} r="6" />
          <text className="stats-value" x={x(shown.index)} y={y(shown.remembered) - 12} textAnchor="middle">
            {t.remembered(String(shown.remembered))}
          </text>
          <WeekAxis weeks={weeks} from={left} to={right} t={t} day={day} />
        </svg>
        <HiddenTable
          caption={t.rememberedTitle}
          columns={[t.rememberedTitle]}
          rows={known.map((week) => [weekName(weeks, week.index, { t, day }), t.remembered(String(week.remembered))])}
        />
      </div>
    </section>
  );
}

function PackBars({ rows, packs, t, locale }: { rows: PackStats[]; packs: CardPack[]; t: StatsMessages; locale: Locale }) {
  const finished = rows.filter((row) => row.mastered === row.total).length;
  const started = rows.length - finished;
  const summary = [
    ...(finished > 0 ? [t.packsFinished(finished)] : []),
    ...(started > 0 ? [t.packsStarted(started)] : []),
  ].join(", ");

  return (
    <section className="stats-panel" aria-label={t.packsTitle}>
      <h2>{t.packsTitle}</h2>
      <p>{summary}.</p>
      <ul className="stats-packs">
        {rows.map(({ packId, mastered, total }) => {
          const pack = packs.find((candidate) => candidate.id === packId);
          if (!pack) return null;
          return (
            <li key={packId}>
              <span className="stats-pack-mark" data-theme={pack.theme} lang="zh-Hans" aria-hidden="true">{pack.mark}</span>
              <span className="stats-pack-name">{localized(pack.title, locale)}</span>
              <span className="stats-pack-count">
                {mastered === total ? <><AppIcon name="mastered" />{t.packAll(String(total))}</> : t.packSome(String(mastered), String(total))}
              </span>
              <span className="stats-pack-track" aria-hidden="true">
                <span style={{ width: `${(mastered / total) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

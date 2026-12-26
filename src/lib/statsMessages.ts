import type { Locale } from "../types";
import type { StatsRange } from "./stats";

// Lives apart from messages.ts so the copy loads with the lazy stats screen.
// The Mac app fills in the same sentences, so every function may only insert
// its arguments and choose between one and many.
export interface StatsMessages {
  back: string;
  rangeAria: string;
  ranges: Record<StatsRange, string>;
  know: (count: number) => string;
  learning: (count: number) => string;
  /** Follow `know`; the first of each pair is highlighted. */
  gainedAll: string;
  gainedAllRest: (range: string) => string;
  gained: (count: number) => string;
  /** In place of `gained` when the past is an estimate. */
  gainedAbout: (count: number) => string;
  gainedRest: (range: string) => string;
  /** Follows `rememberedUp`. */
  gainedInRange: (range: string) => string;
  mastered: string;
  stillLearning: string;
  curveAria: string;
  estimated: (day: string) => string;
  answeredTitle: string;
  answered: (count: number) => string;
  answeredEmpty: string;
  thisWeek: string;
  weekTo: (day: string) => string;
  rememberedTitle: string;
  rememberedUp: (from: string, to: string) => string;
  remembered: (share: string) => string;
  rememberedEmpty: string;
  packsTitle: string;
  packsFinished: (count: number) => string;
  packsStarted: (count: number) => string;
  packAll: (total: string) => string;
  packSome: (mastered: string, total: string) => string;
  emptyTitle: string;
  emptyBody: string;
}

const es: StatsMessages = {
  back: "Volver a Estudiar",
  rangeAria: "Periodo",
  ranges: { 28: "4 semanas", 91: "3 meses", 182: "6 meses" },
  know: (count) => (count === 1 ? "Dominas 1 carta" : `Dominas ${count} cartas`),
  learning: (count) => (count === 1 ? "Estás aprendiendo 1 carta" : `Estás aprendiendo ${count} cartas`),
  gainedAll: "todas",
  gainedAllRest: (range) => `en ${range}`,
  gained: (count) => `${count} más`,
  gainedAbout: (count) => (count === 1 ? "1 más" : `unas ${count} más`),
  gainedRest: (range) => `que hace ${range}`,
  gainedInRange: (range) => `en ${range}`,
  mastered: "Dominadas",
  stillLearning: "Aprendiendo",
  curveAria: "Cartas dominadas y cartas que estás aprendiendo, a lo largo del tiempo",
  estimated: (day) =>
    `Haoly guarda un registro diario desde el ${day}. Lo anterior es una estimación según tus cartas guardadas.`,
  answeredTitle: "Cartas que respondiste",
  answered: (count) => (count === 1 ? "1 respuesta" : `${count} respuestas`),
  answeredEmpty: "Tus respuestas se cuentan desde hoy. Aquí verás tu primera semana.",
  thisWeek: "esta semana",
  weekTo: (day) => `en la semana hasta el ${day}`,
  rememberedTitle: "Cartas que recordaste",
  rememberedUp: (from, to) => `Del ${from} % al ${to} %`,
  remembered: (share) => `${share} %`,
  rememberedEmpty: "Responde unas cuantas cartas y aquí verás cuántas recuerdas.",
  packsTitle: "Tus packs",
  packsFinished: (count) => (count === 1 ? "1 terminado" : `${count} terminados`),
  packsStarted: (count) => `${count} en marcha`,
  packAll: (total) => `Las ${total}`,
  packSome: (mastered, total) => `${mastered} de ${total}`,
  emptyTitle: "Tu progreso empieza con la primera carta",
  emptyBody: "Responde unas cuantas en Estudiar y vuelve aquí para verlo crecer.",
};

const en: StatsMessages = {
  back: "Back to Study",
  rangeAria: "Time range",
  ranges: { 28: "4 weeks", 91: "3 months", 182: "6 months" },
  know: (count) => (count === 1 ? "You know 1 card" : `You know ${count} cards`),
  learning: (count) => (count === 1 ? "You're learning 1 card" : `You're learning ${count} cards`),
  gainedAll: "all of them",
  gainedAllRest: (range) => `mastered in ${range}`,
  gained: (count) => `${count} more`,
  gainedAbout: (count) => (count === 1 ? "1 more" : `about ${count} more`),
  gainedRest: (range) => `than ${range} ago`,
  gainedInRange: (range) => `in ${range}`,
  mastered: "Mastered",
  stillLearning: "Still learning",
  curveAria: "Cards mastered and cards still learning, over time",
  estimated: (day) =>
    `Haoly has kept a daily record since ${day}. Anything earlier is an estimate from your saved cards.`,
  answeredTitle: "Cards you answered",
  answered: (count) => (count === 1 ? "1 answer" : `${count} answers`),
  answeredEmpty: "Your answers count from today. Your first week will show here.",
  thisWeek: "this week",
  weekTo: (day) => `in the week to ${day}`,
  rememberedTitle: "Cards you remembered",
  rememberedUp: (from, to) => `Up from ${from}% to ${to}%`,
  remembered: (share) => `${share}%`,
  rememberedEmpty: "Answer a few cards to see how many you remember.",
  packsTitle: "Your packs",
  packsFinished: (count) => `${count} finished`,
  packsStarted: (count) => `${count} on the way`,
  packAll: (total) => `All ${total}`,
  packSome: (mastered, total) => `${mastered} of ${total}`,
  emptyTitle: "Your progress starts with the first card",
  emptyBody: "Answer a few in Study, then come back to watch it grow.",
};

export const statsMessages: Record<Locale, StatsMessages> = { es, en };

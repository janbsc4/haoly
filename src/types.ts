export const NEUTRAL_STUDY_DIRECTIONS = ["hanzi-meaning", "meaning-hanzi"] as const;
export const LEGACY_DIRECTIONS = ["hanzi-es", "es-hanzi"] as const;
export const CONCEPT_DIRECTION = "concept";

export type Locale = "es" | "en";
export type NeutralDirection =
  | (typeof NEUTRAL_STUDY_DIRECTIONS)[number]
  | typeof CONCEPT_DIRECTION;
export type StudyDirection = NeutralDirection | (typeof LEGACY_DIRECTIONS)[number];
export type ProgressStatus = "learning" | "known";
export type StudyView = "study" | "mastered" | "favorites";
export type CardType = "palabra" | "frase" | "concepto";

export interface LocalizedText {
  es: string;
  en: string;
}

export interface Flashcard {
  id: string;
  tipo: CardType;
  tema: string;
  hanzi: string;
  pinyin: string;
  espanol: string;
  explicacion: string;
  ejemplo_hanzi: string;
  ejemplo_pinyin: string;
  ejemplo_espanol: string;
  pagina: string;
  etiquetas: string;
  nombres_propios: string;
  ingles: string;
  explicacion_ingles: string;
  ejemplo_ingles: string;
  etiquetas_ingles: string;
}

export interface StudyUnit {
  key: string;
  cardId: string;
  direction: NeutralDirection;
  card: Flashcard;
}

export interface CardPack {
  id: string;
  title: LocalizedText;
  description: LocalizedText;
  mark: string;
  theme: "cinnabar" | "jade" | "amber" | "lilac";
}

export type PackIdByCardId = Record<string, string>;

export interface CardPackState {
  openPackIds: string[];
  clientUpdatedAt: number;
  serverUpdatedAt: number | null;
  resetAt: number;
  schemaVersion: 1;
}

export interface ProgressEntry {
  cardId: string;
  direction: StudyDirection;
  status: ProgressStatus;
  clientUpdatedAt: number;
  serverUpdatedAt: number | null;
  resetAt?: number;
  schemaVersion: 1 | 2;
  /** Successful spaced reviews since the unit was last mastered; absent means 0. */
  reviewStage?: number;
  /** Times the learner missed this unit, including failed reviews; absent means 0. */
  lapses?: number;
  /** Recalls in a row since the last miss; absent means 0. */
  streak?: number;
  /** The learner's own days (YYYY-MM-DD) of recalls since the last miss, until they add up to mastery. */
  recallDays?: string[];
}

export type RecallOutcome = "missed" | "recalled";

export type ProgressMap = Record<string, ProgressEntry>;

export interface FavoriteEntry {
  cardId: string;
  favorite: boolean;
  clientUpdatedAt: number;
  serverUpdatedAt: number | null;
  resetAt?: number;
  schemaVersion: 1 | 2;
}

export type FavoriteMap = Record<string, FavoriteEntry>;

/** What one device saw a learner do on one day. Its key is `<day>_<source>`. */
export interface StudyDay {
  /** The learner's own calendar day, as YYYY-MM-DD. */
  day: string;
  /** The device that wrote it, or "estimate" for the past before days were kept. */
  source: string;
  answered: number;
  missed: number;
  recalled: number;
  /** Study Units mastered and still learning after the day's last answer. */
  mastered: number;
  learning: number;
  clientUpdatedAt: number;
  serverUpdatedAt: number | null;
  resetAt: number;
  schemaVersion: 2;
}

export type StudyDayMap = Record<string, StudyDay>;

export interface Filters {
  query: string;
  topic: string;
  type: CardType | "all";
}

export interface SessionTally {
  primary: number;
  secondary: number;
  skipped: number;
  /** Sprinkled reviews confirmed as still known. */
  reviewed: number;
}

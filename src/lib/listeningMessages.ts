import type { Locale } from "../types";
import type { DrillKind } from "./listening";

// Lives apart from messages.ts so the copy loads with the lazy Listen panel.
export interface ListeningMessages {
  title: string;
  description: string;
  kindsAria: string;
  kinds: Record<DrillKind, string>;
  prompts: Record<DrillKind, string>;
  progress: (current: number, total: number) => string;
  progressAria: string;
  play: string;
  slow: string;
  toneNames: [string, string, string, string, string];
  neutralShort: string;
  undo: string;
  slotsAria: string;
  spaceKey: string;
  optionsAria: string;
  correct: string;
  wrong: string;
  sandhi: (spoken: string) => string;
  next: string;
  finish: string;
  summaryEyebrow: string;
  summaryTitle: (correct: number, total: number) => string;
  summaryPerfect: string;
  summaryReview: string;
  again: string;
  muted: string;
  unmute: string;
  unsupported: string;
  noVoice: string;
  voiceSettings: string;
  empty: string;
}

const es: ListeningMessages = {
  title: "Escucha",
  description:
    "Oye palabras de tus packs abiertos y di qué oyes. Los tonos son lo más difícil del chino; aquí los entrenas de oído.",
  kindsAria: "Tipo de ejercicio",
  kinds: { tones: "Tonos", pinyin: "Pinyin", meaning: "Significado" },
  prompts: {
    tones: "¿Qué tonos oyes?",
    pinyin: "¿Qué pinyin oyes?",
    meaning: "¿Qué significa?",
  },
  progress: (current, total) => `${current} de ${total}`,
  progressAria: "Progreso de la escucha",
  play: "Escuchar otra vez",
  slow: "Más despacio",
  toneNames: ["Primer tono", "Segundo tono", "Tercer tono", "Cuarto tono", "Tono neutro"],
  neutralShort: "neutro",
  undo: "Borrar el último tono",
  slotsAria: "Tus tonos",
  spaceKey: "Espacio",
  optionsAria: "Opciones",
  correct: "¡Bien!",
  wrong: "Casi.",
  sandhi: (spoken) =>
    `Se pronuncia ${spoken}: un tercer tono seguido de otro tercer tono se dice como segundo tono.`,
  next: "Siguiente",
  finish: "Ver resultado",
  summaryEyebrow: "Ronda terminada",
  summaryTitle: (correct, total) => `${correct} de ${total} bien`,
  summaryPerfect: "Las has acertado todas.",
  summaryReview: "Para repasar",
  again: "Otra ronda",
  muted: "La pronunciación está silenciada y la escucha la necesita.",
  unmute: "Activar pronunciación",
  unsupported: "Este navegador no puede reproducir voz, así que la escucha no está disponible.",
  noVoice: "Este dispositivo no tiene una voz china; puede que el audio no suene en chino.",
  voiceSettings: "Ajustes de voz",
  empty: "Abre un pack con palabras para practicar la escucha.",
};

const en: ListeningMessages = {
  title: "Listen",
  description:
    "Hear words from your open packs and say what you hear. Tones are the hardest part of Chinese; this trains them by ear.",
  kindsAria: "Drill type",
  kinds: { tones: "Tones", pinyin: "Pinyin", meaning: "Meaning" },
  prompts: {
    tones: "Which tones do you hear?",
    pinyin: "Which pinyin do you hear?",
    meaning: "What does it mean?",
  },
  progress: (current, total) => `${current} of ${total}`,
  progressAria: "Listening progress",
  play: "Play again",
  slow: "Slower",
  toneNames: ["First tone", "Second tone", "Third tone", "Fourth tone", "Neutral tone"],
  neutralShort: "neutral",
  undo: "Clear the last tone",
  slotsAria: "Your tones",
  spaceKey: "Space",
  optionsAria: "Options",
  correct: "Correct!",
  wrong: "Not quite.",
  sandhi: (spoken) =>
    `Said as ${spoken}: a third tone before another third tone is said as a second tone.`,
  next: "Next",
  finish: "See results",
  summaryEyebrow: "Round complete",
  summaryTitle: (correct, total) => `${correct} of ${total} right`,
  summaryPerfect: "You got every one.",
  summaryReview: "To review",
  again: "Another round",
  muted: "Pronunciation is muted, and listening needs it.",
  unmute: "Turn pronunciation on",
  unsupported: "This browser can't play speech, so listening isn't available.",
  noVoice: "This device has no Chinese voice, so the audio may not sound Chinese.",
  voiceSettings: "Voice settings",
  empty: "Open a pack with words to practice listening.",
};

export const listeningMessages: Record<Locale, ListeningMessages> = { es, en };

import type { Locale } from "../types";

/** Account menu entries; the rest of the prompt copy loads lazily with the prompts. */
export const studyPromptMenu: Record<Locale, { install: string; reminders: string }> = {
  es: { install: "Instalar Haoly", reminders: "Recordatorios de estudio" },
  en: { install: "Install Haoly", reminders: "Study reminders" },
};

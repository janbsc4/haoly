import { z } from "zod/mini";

export const CHAT_MAX_MESSAGE = 1500;
export const CHAT_MAX_HISTORY = 24;
export const CHAT_MAX_HISTORY_CHARS = 12000;
export const DEFAULT_CHAT_MODEL = "openai/gpt-6-luna";

export function chatModelLabel(model: string): string {
  if (model === "openai/gpt-6-luna") return "GPT-6 Luna";
  if (model === "glm-5.3-flash" || model === "glm-5.3-flash-free") return "GLM-5.3-Flash";
  if (model === "mimo-v2.6-flash") return "MiMo-V2.6-Flash";
  return model;
}

// zod/mini keeps the browser's lazy chat chunk small; the Worker shares these schemas.
const cardId = z.string().check(z.regex(/^FC\d{3}$/));
const trimmedText = (min: number, max: number) =>
  z.string().check(z.trim(), z.minLength(min), z.maxLength(max));

export const chatProgressSchema = z.strictObject({
  cardId,
  direction: z.enum(["hanzi-meaning", "meaning-hanzi", "concept"]),
  status: z.enum(["learning", "known"]),
});

export const chatRequestSchema = z
  .strictObject({
    sessionId: z.uuid(),
    locale: z.enum(["en", "es"]),
    supportsExplanations: z.optional(z.boolean()),
    topic: trimmedText(0, 80),
    progress: z.array(chatProgressSchema).check(z.maxLength(2000)),
    messages: z
      .array(
        z.strictObject({
          role: z.enum(["user", "assistant"]),
          content: trimmedText(1, 3000),
        }),
      )
      .check(z.minLength(1), z.maxLength(CHAT_MAX_HISTORY)),
  })
  .check(
    z.superRefine((request, context) => {
      const last = request.messages.at(-1);
      if (last?.role !== "user" || last.content.length > CHAT_MAX_MESSAGE) {
        context.addIssue({
          code: "custom",
          message: "Expected a learner message of at most 1500 characters.",
        });
      }
      if (
        request.messages.reduce(
          (sum, message) => sum + message.content.length,
          0,
        ) > CHAT_MAX_HISTORY_CHARS
      ) {
        context.addIssue({
          code: "custom",
          message: "Conversation exceeds the context limit.",
        });
      }
    }),
  );

export const naturalnessSchema = z
  .object({
    level: z.enum(["natural", "mostly_natural", "needs_work"]),
    explanation: trimmedText(1, 1000),
    betterChinese: trimmedText(0, 1500),
  })
  .check(
    z.refine(
      (assessment) => assessment.level === "natural" || assessment.betterChinese.length > 0,
      { message: "An answer needing improvement must include a better Chinese sentence." },
    ),
  );

const conversationReplySchema = z.object({
  // Missing kind keeps replies from older backends and saved history readable.
  kind: z.optional(z.literal("conversation")),
  chinese: trimmedText(1, 1500),
  pinyin: trimmedText(1, 2000),
  meaning: trimmedText(1, 2000),
  feedback: trimmedText(0, 2000),
  // Older saved conversations and replies from the previous backend have no assessment.
  naturalness: z.optional(z.nullable(naturalnessSchema)),
  hint: trimmedText(1, 1000),
  practicedCardIds: z.array(cardId).check(z.maxLength(12)),
});

const explanationReplySchema = z.object({
  kind: z.literal("explanation"),
  explanation: trimmedText(1, 3000),
  naturalness: z._default(z.null(), null),
  practicedCardIds: z._default(z.array(cardId).check(z.maxLength(0)), []),
});

export const tutorReplySchema = z.union([
  conversationReplySchema,
  explanationReplySchema,
]);

export const chatResponseSchema = z.object({
  model: trimmedText(1, 120),
  reply: tutorReplySchema,
  targetCardIds: z.array(cardId).check(z.maxLength(5)),
  remaining: z.int().check(z.nonnegative()),
});

export type ChatProgress = z.infer<typeof chatProgressSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export type TutorReply = z.infer<typeof tutorReplySchema>;
export type ChatResponse = z.infer<typeof chatResponseSchema>;

export interface ChatCard {
  id: string;
  tipo: "palabra" | "frase" | "concepto";
  tema: string;
  hanzi: string;
  pinyin: string;
  espanol: string;
  ingles: string;
  explicacion: string;
  explicacion_ingles: string;
  ejemplo_hanzi: string;
}

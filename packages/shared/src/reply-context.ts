import { z } from "zod";
import { AI_LIMITS } from "./ai-limits.ts";
import { VOICE_LIMITS } from "./domain.ts";

export type ReplyContext = {
  purpose?: string;
  mustInclude?: string;
  person?: { notes: string; myTone: string };
  previous?: { source: string; selectedDraft: string }[];
  voiceExamples?: string[];
};

export const replyContextSchema = z.object({
  purpose: z.string().max(AI_LIMITS.purposeChars).optional(),
  mustInclude: z.string().max(AI_LIMITS.mustIncludeChars).optional(),
  person: z.object({ notes: z.string().max(AI_LIMITS.personNotesChars), myTone: z.string().max(AI_LIMITS.personToneChars) }).strict().optional(),
  previous: z.array(z.object({ source: z.string().max(AI_LIMITS.sourceChars), selectedDraft: z.string().max(AI_LIMITS.draftChars) }).strict()).max(AI_LIMITS.previousCount).optional(),
  voiceExamples: z.array(z.string().trim().min(1).max(VOICE_LIMITS.chars)).max(VOICE_LIMITS.examples).optional(),
}).strict().superRefine((context, validation) => {
  const chars = (context.previous ?? []).reduce((sum, item) => sum + item.source.length + item.selectedDraft.length, 0);
  if (chars > AI_LIMITS.previousContextChars) validation.addIssue({ code: "too_big", origin: "string", maximum: AI_LIMITS.previousContextChars, inclusive: true, path: ["previous"], message: "이전 맥락을 조금 줄여주세요." });
});

/** The caller selects same-topic history. No semantic guesses or silent clipping. */
export function prepareReplyContext(value?: ReplyContext): ReplyContext | undefined {
  const context = replyContextSchema.parse(value ?? {});
  const purpose = context.purpose?.trim();
  const mustInclude = context.mustInclude?.trim();
  const person = context.person && { notes: context.person.notes.trim(), myTone: context.person.myTone.trim() };
  const previous = context.previous?.filter(item => item.source.trim() || item.selectedDraft.trim());
  const result: ReplyContext = {
    ...(purpose ? { purpose } : {}), ...(mustInclude ? { mustInclude } : {}),
    ...(person && (person.notes || person.myTone) ? { person } : {}),
    ...(previous?.length ? { previous } : {}),
    ...(context.voiceExamples?.length ? {voiceExamples:context.voiceExamples} : {}),
  };
  return Object.keys(result).length ? result : undefined;
}

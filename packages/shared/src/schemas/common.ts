// ---- Path: /packages/shared/src/schemas/common.ts ----
import { z } from "zod";
import { LIMITS } from "../constants";

export const LanguageSchema = z.enum(["bn", "en", "banglish"]);
export type Language = z.infer<typeof LanguageSchema>;

export const ModeSchema = z.enum(["topic_explainer", "socratic_helper", "exam_prep"]);
export type Mode = z.infer<typeof ModeSchema>;

export const InkSchema = z.enum(["charcoal", "coral", "emerald", "muted"]);
export type Ink = z.infer<typeof InkSchema>;

export const UuidSchema = z.string().uuid();

/** Model-authored identifiers, e.g. "s2_t3_a1". Lowercase, starts with a letter. */
export const LocalIdSchema = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/, "invalid local id");

export const PdfPageSchema = z.number().int().min(1).max(LIMITS.PDF_MAX_PAGES_USER);

export const BridgeKeySchema = z.enum(["hand_ack", "resume", "still_there", "reveal_confirm"]);
export type BridgeKey = z.infer<typeof BridgeKeySchema>;

/**
 * Text that will be rendered or spoken. Rejects URLs, markdown links, HTML-ish tags,
 * control characters and bidi-override characters (prompt-injection / spoofing surface).
 */
const UNSAFE_TEXT =
  // eslint-disable-next-line no-control-regex
  /(https?:\/\/|www\.|javascript:|data:|<\/?[a-z][^>]*>|\]\(|[\u0000-\u0008\u000B\u000C\u000E-\u001F\u202A-\u202E\u2066-\u2069])/i;

export const safeText = (max: number, min = 1) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((s) => !UNSAFE_TEXT.test(s), {
      message: "text contains URLs, markup, or control characters",
    });

export const PlaybackPointerSchema = z.object({
  slide_index: z.number().int().min(0).max(LIMITS.MAX_SLIDES - 1),
  step_index: z.number().int().min(0).max(LIMITS.MAX_STEPS_PER_SLIDE - 1),
});
export type PlaybackPointer = z.infer<typeof PlaybackPointerSchema>;

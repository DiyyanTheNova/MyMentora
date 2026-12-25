// ---- Path: /apps/api/src/services/lessons/resolve-tts-text.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { BRIDGE_PHRASES, getDemoLesson, goldenFor, LIMITS, type DemoSlug, type Mode, type TtsRequest } from "@tutor/shared";
import type { LessonRow } from "./access";

const SpokenStepsSchema = z.array(
  z.object({ speech_text: z.string(), tts_text: z.string().optional() }).passthrough(),
);

/**
 * D19: the client sends a REFERENCE; the text always comes from the database (step / qa step),
 * a built-in golden fixture (for Sample Lessons), or bridge-phrases.ts (bridge).
 * There is no code path that speaks client-supplied text.
 * Returns null when the reference does not exist → the route answers 404.
 */
export async function resolveTtsText(
  user: SupabaseClient,
  lesson: LessonRow,
  req: TtsRequest,
): Promise<string | null> {
  const ref = req.ref;

  if (ref.kind === "bridge") {
    return BRIDGE_PHRASES[req.language][ref.key];
  }

  if (ref.kind === "step") {
    const step = lesson.protocol?.slides[ref.slide_index]?.steps[ref.step_index];
    if (!step) return null;
    return clamp(step.tts_text ?? step.speech_text);
  }

  // ref.kind === "qa": RLS-scoped read of the stored answer steps
  const { data, error } = await user
    .from("qa_logs")
    .select("answer_steps")
    .eq("lesson_id", lesson.id)
    .eq("request_id", ref.request_id)
    .maybeSingle();
  if (error) throw new Error("qa_lookup_failed");
  const steps = SpokenStepsSchema.safeParse(data?.answer_steps);
  if (!steps.success) return null;
  const s = steps.data[ref.n];
  return s ? clamp(s.tts_text ?? s.speech_text) : null;
}

/** Resolves TTS text for a Sample Lesson (`ModeSchema` or 15-demo slug) strictly from server-owned fixtures or in-memory QA cache. */
export function resolveFixtureTtsText(
  mode: Mode,
  req: TtsRequest,
  sampleQaSteps?: readonly { speech_text: string; tts_text?: string }[] | null,
  demoSlug?: DemoSlug | null,
): string | null {
  const ref = req.ref;
  if (ref.kind === "bridge") {
    return BRIDGE_PHRASES[req.language][ref.key];
  }
  if (ref.kind === "step") {
    const protocol = demoSlug ? getDemoLesson(demoSlug).protocol : goldenFor(mode);
    const step = protocol.slides[ref.slide_index]?.steps[ref.step_index];
    if (!step) return null;
    return clamp(step.tts_text ?? step.speech_text);
  }
  const s = sampleQaSteps?.[ref.n];
  return s ? clamp(s.tts_text ?? s.speech_text) : null;
}

function clamp(text: string): string | null {
  const t = text.trim().slice(0, LIMITS.TTS_TEXT_MAX);
  return t.length > 0 ? t : null;
}

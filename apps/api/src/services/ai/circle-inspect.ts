// ---- Path: /apps/api/src/services/ai/circle-inspect.ts ----
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { LocalIdSchema, safeText, type PlaybackPointer } from "@tutor/shared";
import type { LooseProtocol } from "../lessons/access";
import { CIRCLE_INSPECT_SYSTEM, buildCircleInspectUserText } from "./prompts/circle-inspect";
import type { AiRouter, ModelAttemptTrace } from "./router";

export const CircleFindingsSchema = z.object({
  circled_target_ids: z.array(LocalIdSchema).max(6).default([]),
  transcribed_text: safeText(300, 0),
  confusion_hypothesis: safeText(300, 0),
  needs_pdf_lookup: z.boolean().default(false),
});
export type CircleFindings = z.infer<typeof CircleFindingsSchema>;

export interface WarnLogger {
  warn(obj: object, msg?: string): void;
  debug(obj: object, msg?: string): void;
}

function actionLabel(a: Record<string, unknown>): string {
  for (const key of ["text", "latex", "title", "prompt"]) {
    const v = a[key];
    if (typeof v === "string") return v.slice(0, 100);
  }
  return "";
}

/** Public board content up to (and including) the pointer step: ids, types and short labels only. */
export function describeBoardUpTo(
  protocol: LooseProtocol,
  pointer: PlaybackPointer,
  maxChars = 3000,
): { text: string; actionIds: Set<string> } {
  const lines: string[] = [];
  const ids = new Set<string>();
  for (let si = 0; si <= pointer.slide_index; si += 1) {
    const slide = protocol.slides[si];
    if (!slide) break;
    lines.push(`Slide ${si + 1}: ${slide.title}`);
    const last = si === pointer.slide_index ? pointer.step_index : slide.steps.length - 1;
    for (let ti = 0; ti <= last; ti += 1) {
      const step = slide.steps[ti];
      if (!step) break;
      for (const a of step.canvas_actions) {
        ids.add(a.id);
        lines.push(`- ${a.id} (${a.type}): ${actionLabel(a)}`);
      }
    }
  }
  return { text: lines.join("\n").slice(0, maxChars), actionIds: ids };
}

export interface InspectArgs {
  router: AiRouter;
  logger: WarnLogger;
  png: Buffer;
  question: string;
  board: { text: string; actionIds: Set<string> };
  signal?: AbortSignal | undefined;
}

/**
 * Returns null on any failure: the answer then falls back to a text-only turn
 * (§4.8: "Circle & Ask falls back to text question"). Findings are untrusted model output:
 * schema-checked (safeText) and ids filtered to real board ids.
 */
export async function inspectCircle(
  a: InspectArgs,
): Promise<{ findings: CircleFindings; traces: ModelAttemptTrace[] } | null> {
  if (!a.router.hasAvailableEntries("vision")) return null;
  try {
    const out = await a.router.generateObject({
      role: "circle_inspect",
      tier: "vision",
      system: CIRCLE_INSPECT_SYSTEM,
      parts: [
        {
          kind: "text",
          text: buildCircleInspectUserText({
            question: a.question,
            boardListing: a.board.text,
            nonce: randomUUID().replace(/-/g, ""),
          }),
        },
        { kind: "image", mime: "image/png", data: a.png },
      ],
      schema: CircleFindingsSchema,
      ...(a.signal ? { signal: a.signal } : {}),
    });
    const raw = CircleFindingsSchema.parse(out.value);
    const findings: CircleFindings = {
      ...raw,
      circled_target_ids: raw.circled_target_ids.filter((id) => a.board.actionIds.has(id)),
    };
    return { findings, traces: out.traces };
  } catch (err) {
    if (a.signal?.aborted) throw err;
    a.logger.warn({ kind: err instanceof Error ? err.name : "unknown" }, "qa.vision.fallback_to_text");
    return null;
  }
}

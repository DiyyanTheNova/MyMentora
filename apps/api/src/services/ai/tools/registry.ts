// ---- Path: /apps/api/src/services/ai/tools/registry.ts ----
import { z } from "zod";
import { verifyMath, VerifyMathArgsSchema } from "./verify-math";

/** Hard cap per turn for Pass 1 & Q&A tool-calling loop. Pass 2 remains tool-free JSONL. */
export const MAX_TOOL_HOPS = 3;

export const SearchLessonPdfArgsSchema = z.object({
  query: z.string().min(1).max(300),
  pageHint: z.number().int().min(1).max(60).optional(),
});

export const RequestIllustrationArgsSchema = z.object({
  prompt: z.string().min(3).max(400),
  width: z.number().int().min(256).max(1024).default(768),
  height: z.number().int().min(256).max(1024).default(512),
});

export const ToolCallRequestSchema = z.discriminatedUnion("name", [
  z.object({ name: z.literal("search_lesson_pdf"), args: SearchLessonPdfArgsSchema }),
  z.object({ name: z.literal("verify_math"), args: VerifyMathArgsSchema }),
  z.object({ name: z.literal("request_illustration"), args: RequestIllustrationArgsSchema }),
]);

export type ToolCallRequest = z.infer<typeof ToolCallRequestSchema>;
export type ReadOnlyToolName = ToolCallRequest["name"];

export interface ToolDeps {
  searchPdf?: (args: z.infer<typeof SearchLessonPdfArgsSchema>) => Promise<Array<{ page: number; content: string }>>;
  requestIllustration?: (
    args: z.infer<typeof RequestIllustrationArgsSchema>,
  ) => Promise<{ cached: boolean; storagePath: string } | null>;
}

export type ToolExecutionResult =
  | { ok: true; name: ReadOnlyToolName; result: unknown }
  | { ok: false; name: string; error: "invalid_tool_args" | "hop_limit_exceeded" | "tool_unavailable" };

/**
 * Executes a single validated read-only tool call and enforces the 3-hop per-turn cap.
 * Note: `google_search` is handled natively by Gemini grounding (see providers/gemini.ts), not here.
 */
export class ReadOnlyToolExecutor {
  private hops = 0;

  constructor(
    private readonly deps: ToolDeps = {},
    private readonly maxHops: number = MAX_TOOL_HOPS,
  ) {}

  get hopsUsed(): number {
    return this.hops;
  }

  get remainingHops(): number {
    return Math.max(0, this.maxHops - this.hops);
  }

  async execute(rawCall: unknown): Promise<ToolExecutionResult> {
    if (this.hops >= this.maxHops) {
      return { ok: false, name: "unknown", error: "hop_limit_exceeded" };
    }

    const parsed = ToolCallRequestSchema.safeParse(rawCall);
    if (!parsed.success) {
      return { ok: false, name: "unknown", error: "invalid_tool_args" };
    }

    this.hops += 1;
    const call = parsed.data;

    switch (call.name) {
      case "verify_math": {
        return { ok: true, name: call.name, result: verifyMath(call.args) };
      }
      case "search_lesson_pdf": {
        if (!this.deps.searchPdf) {
          return { ok: false, name: call.name, error: "tool_unavailable" };
        }
        const chunks = await this.deps.searchPdf(call.args);
        return { ok: true, name: call.name, result: chunks };
      }
      case "request_illustration": {
        if (!this.deps.requestIllustration) {
          return { ok: false, name: call.name, error: "tool_unavailable" };
        }
        const asset = await this.deps.requestIllustration(call.args);
        return { ok: true, name: call.name, result: asset };
      }
    }
  }
}

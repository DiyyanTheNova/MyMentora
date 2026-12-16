// ---- Path: /apps/api/src/services/ai/qa-ports.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RetrievalMode } from "@tutor/shared";
import { retrieveChunks } from "../rag/retrieve";
import type { WarnLogger } from "./circle-inspect";
import type { AiRouter } from "./router";
import { containsFinalAnswer } from "./socratic";

export interface QaChunk {
  page: number;
  content: string;
}

export async function retrieveForQa(a: {
  router: AiRouter;
  user: SupabaseClient;
  logger: WarnLogger;
  lessonId: string;
  question: string;
  embedModel: string;
  pageHint: number[];
}): Promise<{ mode: RetrievalMode; chunks: QaChunk[] }> {
  try {
    const res = await retrieveChunks(
      {
        client: a.user, // user-scoped: RLS is the safety net (S-21)
        embedder: a.embedModel ? (texts, signal) => a.router.embed(texts, signal) : null,
      },
      {
        lessonId: a.lessonId,
        query: a.question,
        k: 6,
        ...(a.pageHint[0] !== undefined ? { pageHint: a.pageHint[0] } : {}),
      },
    );
    const chunks = res.chunks.map((c) => ({ page: c.page, content: c.content }));
    return { mode: chunks.length > 0 ? res.mode : "none", chunks };
  } catch (err) {
    a.logger.warn({ kind: err instanceof Error ? err.name : "unknown" }, "qa.rag.failed");
    return { mode: "none", chunks: [] };
  }
}

/** §4.7: true when any of the reply's texts contains the (normalised) final answer. */
export function replyLeaks(finalAnswer: string, texts: readonly string[]): boolean {
  return texts.some((t) => containsFinalAnswer(t, finalAnswer));
}

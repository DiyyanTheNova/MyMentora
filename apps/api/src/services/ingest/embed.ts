// ---- Path: /apps/api/src/services/ingest/embed.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIMITS } from "@tutor/shared";
import { AppError } from "../../lib/errors";
import type { Chunk } from "./chunker";

/** Provider-agnostic embedding hook (wired to Gemini/OpenAI in Module 3). Must return 768-d vectors. */
export type Embedder = (texts: string[], signal: AbortSignal) => Promise<number[][]>;

export interface StorableChunk extends Chunk {
  source: "text_layer" | "ocr";
  ocrConfidence: number | null;
}

/** pgvector text literal; identical to JSON array syntax. */
export const toVectorLiteral = (v: number[]): string => `[${v.join(",")}]`;

export function assertVector(v: unknown): asserts v is number[] {
  if (!Array.isArray(v) || v.length !== LIMITS.EMBEDDING_DIMS || !v.every((n) => typeof n === "number" && Number.isFinite(n))) {
    throw new AppError("ai_invalid_output", { message: "Embedding had unexpected dimensions." });
  }
}

/** Embeds in batches of ≤ 64 (R8). A misconfigured provider (wrong dims) is rejected before reaching the DB. */
export async function embedTexts(
  embedder: Embedder,
  texts: string[],
  opts: { signal: AbortSignal; batchSize?: number },
): Promise<number[][]> {
  const size = Math.min(opts.batchSize ?? 64, 64);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += size) {
    opts.signal.throwIfAborted();
    const batch = texts.slice(i, i + size);
    const vectors = await embedder(batch, opts.signal);
    if (vectors.length !== batch.length) throw new AppError("ai_invalid_output");
    for (const v of vectors) assertVector(v);
    out.push(...vectors);
  }
  return out;
}

/**
 * Replaces ALL chunks of a root lesson (re-ingest is idempotent). `vectors` may be null (embedding failed):
 * chunks are still stored so keyword/page-order retrieval works (migration 0006).
 */
export async function storeChunks(
  admin: SupabaseClient,
  args: { lessonId: string; ownerId: string; chunks: StorableChunk[]; vectors: number[][] | null },
): Promise<number> {
  const { lessonId, ownerId, chunks, vectors } = args;
  if (vectors && vectors.length !== chunks.length) throw new AppError("ai_invalid_output");

  const del = await admin.from("lesson_chunks").delete().eq("lesson_id", lessonId);
  if (del.error) throw new AppError("capacity", { message: "Could not store study material." });

  const rows = chunks.map((c, i) => {
    const v = vectors?.[i];
    return {
      lesson_id: lessonId,
      owner_id: ownerId,
      page: c.page,
      chunk_index: c.chunkIndex,
      content: c.content,
      token_count: c.tokenCount,
      source: c.source,
      ocr_confidence: c.ocrConfidence,
      embedding: v ? toVectorLiteral(v) : null,
    };
  });

  for (let i = 0; i < rows.length; i += 100) {
    const { error } = await admin.from("lesson_chunks").insert(rows.slice(i, i + 100));
    if (error) throw new AppError("capacity", { message: "Could not store study material." });
  }
  return rows.length;
}

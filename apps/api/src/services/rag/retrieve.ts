// ---- Path: /apps/api/src/services/rag/retrieve.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { stableHash } from "../../lib/hash";
import { assertVector, toVectorLiteral, type Embedder } from "../ingest/embed";

export interface RetrievedChunk {
  id: string;
  page: number;
  chunk_index: number;
  content: string;
  similarity: number | null; // null for keyword / page-order results
}
export interface RetrieveResult {
  mode: "vector" | "keyword" | "page_order";
  chunks: RetrievedChunk[];
  /** false → nothing in the PDF supports an answer ("not in your PDF" badge). */
  grounded: boolean;
}
export interface RetrieveDeps {
  /** USER-scoped client (RLS applies, S-21). */
  client: SupabaseClient;
  embedder?: Embedder | null;
  signal?: AbortSignal;
}

const VectorRow = z.object({
  id: z.string().uuid(),
  page: z.number().int(),
  chunk_index: z.number().int(),
  content: z.string(),
  similarity: z.number(),
});
const PlainRow = VectorRow.omit({ similarity: true });

// 5-minute query-embedding cache per (lesson, text) — R8.
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX = 500;
const embedCache = new Map<string, { v: number[]; exp: number }>();

async function embedQuery(embedder: Embedder, lessonId: string, query: string, signal: AbortSignal): Promise<number[]> {
  const key = stableHash(lessonId, query);
  const hit = embedCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.v;
  const [v] = await embedder([query], signal);
  assertVector(v);
  if (embedCache.size >= CACHE_MAX) embedCache.delete(embedCache.keys().next().value as string);
  embedCache.set(key, { v, exp: Date.now() + CACHE_TTL_MS });
  return v;
}

const STOP = new Set(["the", "a", "an", "of", "and", "or", "to", "in", "is", "are", "was", "be", "it", "this", "that", "for", "on", "with", "as", "what", "how", "why", "does", "do"]);
export function tokenize(s: string): string[] {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

/** BM25-lite: idf-weighted overlap of distinct query terms; needs ≥ min(2, |terms|) distinct matches. */
export function keywordRank(query: string, candidates: RetrievedChunk[], k: number): RetrievedChunk[] {
  const terms = [...new Set(tokenize(query))];
  if (terms.length === 0 || candidates.length === 0) return [];
  const sets = candidates.map((c) => new Set(tokenize(c.content)));
  const df = terms.map((t) => sets.reduce((n, s) => n + (s.has(t) ? 1 : 0), 0));
  const need = Math.min(2, terms.length);
  const scored = candidates
    .map((c, i) => {
      let score = 0;
      let matched = 0;
      terms.forEach((t, j) => {
        if (sets[i]?.has(t)) {
          matched += 1;
          score += Math.log(1 + candidates.length / Math.max(1, df[j] ?? 1));
        }
      });
      return { c, score, matched };
    })
    .filter((x) => x.matched >= need)
    .sort((a, b) => b.score - a.score || a.c.page - b.c.page || a.c.chunk_index - b.c.chunk_index);
  return scored.slice(0, k).map((x) => x.c);
}

export function pageOrder(candidates: RetrievedChunk[], k: number, pageHint?: number): RetrievedChunk[] {
  const sorted = [...candidates].sort((a, b) => {
    const da = pageHint ? Math.abs(a.page - pageHint) : 0;
    const db = pageHint ? Math.abs(b.page - pageHint) : 0;
    return da - db || a.page - b.page || a.chunk_index - b.chunk_index;
  });
  return sorted.slice(0, k);
}

async function loadCandidates(client: SupabaseClient, lessonId: string): Promise<RetrievedChunk[]> {
  // Variants (mode switch) share the ROOT lesson's chunks.
  const { data: lesson } = await client.from("lessons").select("source_lesson_id").eq("id", lessonId).maybeSingle();
  const rootId = (lesson as { source_lesson_id?: string | null } | null)?.source_lesson_id ?? lessonId;
  const { data, error } = await client
    .from("lesson_chunks")
    .select("id,page,chunk_index,content")
    .eq("lesson_id", rootId)
    .order("page", { ascending: true })
    .order("chunk_index", { ascending: true })
    .limit(400);
  if (error || !data) return [];
  return z
    .array(PlainRow)
    .catch([])
    .parse(data)
    .map((r) => ({ ...r, similarity: null }));
}

/** pgvector cosine search → keyword fallback → page-order fallback (only when embeddings were unavailable). */
export async function retrieveChunks(
  deps: RetrieveDeps,
  args: { lessonId: string; query: string; k?: number; minSimilarity?: number; pageHint?: number },
): Promise<RetrieveResult> {
  const k = Math.min(args.k ?? 4, 12);
  const minSimilarity = args.minSimilarity ?? 0.35;
  const signal = deps.signal ?? new AbortController().signal;

  let vectorOk = false;
  if (deps.embedder) {
    try {
      const vec = await embedQuery(deps.embedder, args.lessonId, args.query, signal);
      const { data, error } = await deps.client.rpc("match_lesson_chunks", {
        p_lesson_id: args.lessonId,
        p_query_embedding: toVectorLiteral(vec),
        p_match_count: k,
        p_min_similarity: minSimilarity,
      });
      if (error) throw new Error("rpc failed");
      const rows = z.array(VectorRow).parse(data ?? []);
      vectorOk = true;
      if (rows.length > 0) return { mode: "vector", chunks: rows, grounded: true };
    } catch {
      vectorOk = false; // embedding or RPC failure → degrade, never fail the question
    }
  }

  const candidates = await loadCandidates(deps.client, args.lessonId);
  const kw = keywordRank(args.query, candidates, k);
  if (kw.length > 0) return { mode: "keyword", chunks: kw, grounded: true };
  if (vectorOk) return { mode: "vector", chunks: [], grounded: false };
  return { mode: "page_order", chunks: pageOrder(candidates, k, args.pageHint), grounded: false };
}

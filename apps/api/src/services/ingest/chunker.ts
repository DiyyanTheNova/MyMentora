// ---- Path: /apps/api/src/services/ingest/chunker.ts ----
import { LIMITS } from "@tutor/shared";

export interface Chunk {
  page: number;
  chunkIndex: number;
  content: string;
  tokenCount: number;
}

const MAX_CHARS = 3_500; // DB check allows 4000

/** Bangla/non-ASCII costs ~2.5× more tokens per character than ASCII (0.6 vs 0.25). */
export function estimateTokens(s: string): number {
  let t = 0;
  for (const ch of s) t += (ch.codePointAt(0) ?? 0) < 128 ? 0.25 : 0.6;
  return Math.ceil(t);
}

const SENTENCE_SPLIT = /(?<=[.!?।॥])\s+|\n+/u;

function splitOversized(unit: string, maxTok: number, maxChars: number): string[] {
  if (estimateTokens(unit) <= maxTok && unit.length <= maxChars) return [unit];
  const hard = Math.max(50, Math.min(maxChars, Math.floor(maxTok / 0.6)));
  const words = unit
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => (w.length <= hard ? [w] : (w.match(new RegExp(`.{1,${hard}}`, "gsu")) ?? [w])));
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && (estimateTokens(next) > maxTok || next.length > maxChars)) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/** Chunks ONE page. Never crosses the page boundary, so `[PDF p. N]` is always accurate. */
export function chunkPage(
  page: number,
  text: string,
  opts: { targetTokens?: number; overlapTokens?: number } = {},
): Chunk[] {
  const target = opts.targetTokens ?? LIMITS.CHUNK_TARGET_TOKENS;
  const overlap = Math.min(opts.overlapTokens ?? LIMITS.CHUNK_OVERLAP_TOKENS, Math.floor(target / 2));

  const units = text
    .split(SENTENCE_SPLIT)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => splitOversized(s, target, MAX_CHARS))
    .map((s) => ({ text: s, tok: estimateTokens(s) }));

  const chunks: Chunk[] = [];
  let cur: typeof units = [];
  let curTok = 0;
  let curChars = 0;
  let hasNew = false;

  const emit = () => {
    const content = cur.map((u) => u.text).join(" ");
    chunks.push({ page, chunkIndex: chunks.length, content, tokenCount: Math.max(1, estimateTokens(content)) });
  };

  for (const u of units) {
    if (cur.length && (curTok + u.tok > target || curChars + u.text.length + 1 > MAX_CHARS)) {
      if (hasNew) emit();
      // carry a tail of ≤ overlap tokens into the next chunk
      const tail: typeof units = [];
      let t = 0;
      for (let i = cur.length - 1; i >= 0; i--) {
        const c = cur[i];
        if (!c || t + c.tok > overlap) break;
        tail.unshift(c);
        t += c.tok;
      }
      cur = tail;
      curTok = t;
      curChars = tail.reduce((n, c) => n + c.text.length + 1, 0);
      hasNew = false;
      while (cur.length && (curTok + u.tok > target || curChars + u.text.length + 1 > MAX_CHARS)) {
        const dropped = cur.shift();
        if (dropped) {
          curTok -= dropped.tok;
          curChars -= dropped.text.length + 1;
        }
      }
    }
    cur.push(u);
    curTok += u.tok;
    curChars += u.text.length + 1;
    hasNew = true;
  }
  if (cur.length && hasNew) emit();
  return chunks;
}

export function chunkPages(pages: Array<{ page: number; text: string }>): Chunk[] {
  return [...pages]
    .sort((a, b) => a.page - b.page)
    .filter((p) => p.text.trim().length > 0)
    .flatMap((p) => chunkPage(p.page, p.text));
}

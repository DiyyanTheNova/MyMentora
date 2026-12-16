// ---- Path: /apps/api/src/services/ingest/ingest.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIMITS } from "@tutor/shared";
import { AppError } from "../../lib/errors";
import { chunkPages } from "./chunker";
import { embedTexts, storeChunks, type Embedder, type StorableChunk } from "./embed";
import { ocrScannedPages, type OcrBatchFn } from "./ocr";
import { extractPdf } from "./pdf-extract";
import { maxPagesFor, validatePdf } from "./pdf-validate";
import { sanitizeText, type InjectionFlag } from "./sanitize";

export interface IngestArgs {
  admin: SupabaseClient;
  rootLessonId: string;
  ownerId: string;
  isAnonymous: boolean;
  bytes: Uint8Array;
  embedder?: Embedder | null;
  ocr?: OcrBatchFn | null;
  signal: AbortSignal;
  onPhase?: (phase: "ingest" | "ocr" | "embed", progress: number) => void;
  log?: { warn: (o: object, m: string) => void };
}

export interface IngestResult {
  pageCount: number;
  sha256: string;
  chunkCount: number;
  embedded: boolean;
  ocrPages: number[];
  injectionSuspected: boolean;
  /** Sanitised per-page text for the planner (still UNTRUSTED → spotlight before prompting). */
  pages: Array<{ page: number; text: string; flags: InjectionFlag[] }>;
}

/** validate → extract (worker) → OCR hook → sanitize → chunk → embed (optional) → store. */
export async function ingestPdf(a: IngestArgs): Promise<IngestResult> {
  a.onPhase?.("ingest", 0);
  const { sha256 } = validatePdf(a.bytes);
  const extracted = await extractPdf(a.bytes, { maxPages: maxPagesFor(a.isAnonymous) });
  a.onPhase?.("ingest", 1);

  a.onPhase?.("ocr", 0);
  const ocr = await ocrScannedPages({
    pdf: a.bytes,
    pages: extracted.pages,
    ocr: a.ocr,
    signal: a.signal,
    onBatchError: (pages) => a.log?.warn({ pages }, "ocr batch failed"),
  });
  a.onPhase?.("ocr", 1);

  const clean = ocr.pages.map((p) => ({ p, s: sanitizeText(p.text) }));
  if (clean.every((c) => c.s.text.length === 0)) throw new AppError("pdf_invalid", { message: "No readable text found in that PDF." });

  const sourceOf = new Map(clean.map((c) => [c.p.page, c.p]));
  const chunks: StorableChunk[] = chunkPages(clean.map((c) => ({ page: c.p.page, text: c.s.text }))).map((c) => ({
    ...c,
    source: sourceOf.get(c.page)?.source ?? "text_layer",
    ocrConfidence: sourceOf.get(c.page)?.ocrConfidence ?? null,
  }));

  a.onPhase?.("embed", 0);
  let vectors: number[][] | null = null;
  if (a.embedder) {
    try {
      vectors = await embedTexts(a.embedder, chunks.map((c) => c.content), { signal: a.signal });
    } catch (e) {
      if (a.signal.aborted) throw e;
      a.log?.warn({ chunks: chunks.length }, "embedding failed; storing chunks for keyword/page-order retrieval");
    }
  }
  const chunkCount = await storeChunks(a.admin, { lessonId: a.rootLessonId, ownerId: a.ownerId, chunks, vectors });
  a.onPhase?.("embed", 1);

  void LIMITS; // (limits are applied inside the stages above)
  return {
    pageCount: extracted.pageCount,
    sha256,
    chunkCount,
    embedded: vectors !== null,
    ocrPages: ocr.ocrPages,
    injectionSuspected: clean.some((c) => c.s.injectionSuspected),
    pages: clean.map((c) => ({ page: c.p.page, text: c.s.text, flags: c.s.flags })),
  };
}

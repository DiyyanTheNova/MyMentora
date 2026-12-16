// ---- Path: /apps/api/src/services/ingest/ocr.ts ----
import { LIMITS } from "@tutor/shared";
import type { ExtractedPage } from "./pdf-extract";
import { renderPdfPages } from "./pdf-extract";

export interface OcrPageResult {
  page: number;
  text: string;
  confidence: number;
}
/** R2 hook: ≤ 4 page PNGs per call (long edge ≤ 1568). Implemented by the strong-vision provider in Module 3. */
export type OcrBatchFn = (images: Array<{ page: number; png: Buffer }>, signal: AbortSignal) => Promise<OcrPageResult[]>;

export interface OcrOutcome {
  pages: ExtractedPage[];
  ocrPages: number[];
  failedPages: number[]; // batch failed, or no OCR provider configured
  skippedPages: number[]; // over the per-lesson cap
}

/**
 * Scanned-page batching. OCR output is UNTRUSTED text (S-11): callers must still run it through sanitize.ts.
 * A failing batch never fails the lesson — its pages simply stay empty.
 */
export async function ocrScannedPages(args: {
  pdf: Uint8Array;
  pages: ExtractedPage[];
  ocr: OcrBatchFn | null | undefined;
  signal: AbortSignal;
  maxPages?: number;
  batchSize?: number;
  onBatchError?: (pages: number[]) => void;
}): Promise<OcrOutcome> {
  const max = args.maxPages ?? LIMITS.OCR_MAX_PAGES_PER_LESSON;
  const size = Math.min(args.batchSize ?? 4, 4);
  const targets = args.pages.filter((p) => p.needsOcr).map((p) => p.page);
  const selected = targets.slice(0, max);
  const skippedPages = targets.slice(max);

  if (!args.ocr || selected.length === 0) {
    return { pages: args.pages, ocrPages: [], failedPages: args.ocr ? [] : selected, skippedPages };
  }

  const byPage = new Map(args.pages.map((p) => [p.page, { ...p }]));
  const ocrPages: number[] = [];
  const failedPages: number[] = [];

  for (let i = 0; i < selected.length; i += size) {
    args.signal.throwIfAborted();
    const batch = selected.slice(i, i + size);
    try {
      const rendered = await renderPdfPages(args.pdf, batch, { maxLongEdge: 1568 });
      const results = await args.ocr(rendered.map((r) => ({ page: r.page, png: r.png })), args.signal);
      for (const r of results) {
        const target = byPage.get(r.page);
        if (!target || !batch.includes(r.page) || typeof r.text !== "string") continue;
        const text = r.text.slice(0, 60_000);
        target.text = text;
        target.needsOcr = text.trim().length < LIMITS.MIN_TEXT_CHARS_PER_PAGE;
        target.source = "ocr";
        target.ocrConfidence = Number.isFinite(r.confidence) ? Math.min(1, Math.max(0, r.confidence)) : 0;
        ocrPages.push(r.page);
      }
    } catch (e) {
      if (args.signal.aborted) throw e;
      failedPages.push(...batch);
      args.onBatchError?.(batch);
    }
  }

  return { pages: args.pages.map((p) => byPage.get(p.page) ?? p), ocrPages, failedPages, skippedPages };
}

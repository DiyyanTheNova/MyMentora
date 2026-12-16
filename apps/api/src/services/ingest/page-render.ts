// ---- Path: /apps/api/src/services/ingest/page-render.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "../../lib/errors";
import { downscalePng, isPng, readPngDimensions } from "../../lib/png";
import { Semaphore } from "../../lib/semaphore";
import { renderPdfPages } from "./pdf-extract";

export const PAGES_BUCKET = "lesson-pdfs";
const MAX_LONG_EDGE = 1400;
const MAX_PNG_BYTES = 4 * 1024 * 1024;

const renderGate = new Semaphore(2, 16); // CPU/memory guard for rasterisation
const inFlight = new Map<string, Promise<Buffer>>();

export const pageCacheKey = (rootLessonId: string, page: number): string => `${rootLessonId}/pages/${page}.png`;

export interface PageRenderArgs {
  rootLessonId: string;
  pdfPath: string; // "{root_lesson_id}/source.pdf"
  page: number;
  pageCount: number;
}

/**
 * Cached page PNG (S-07). Caller MUST have verified ownership already; this uses the service-role client
 * for storage I/O only. Concurrent requests for the same page share one render.
 */
export function getOrRenderPagePng(
  admin: SupabaseClient,
  args: PageRenderArgs,
  log?: { warn: (o: object, m: string) => void },
): Promise<Buffer> {
  if (!Number.isInteger(args.page) || args.page < 1 || args.page > args.pageCount) {
    return Promise.reject(new AppError("not_found"));
  }
  const key = pageCacheKey(args.rootLessonId, args.page);
  const existing = inFlight.get(key);
  if (existing) return existing;

  const job = (async () => {
    const store = admin.storage.from(PAGES_BUCKET);

    const cached = await store.download(key);
    if (!cached.error && cached.data) {
      const buf = Buffer.from(await cached.data.arrayBuffer());
      if (isPng(buf)) return buf;
    }

    const pdf = await store.download(args.pdfPath);
    if (pdf.error || !pdf.data) throw new AppError("not_found");
    const pdfBytes = new Uint8Array(await pdf.data.arrayBuffer());

    const [rendered] = await renderGate.run(() => renderPdfPages(pdfBytes, [args.page], { maxLongEdge: MAX_LONG_EDGE }));
    if (!rendered) throw new AppError("not_found");

    let png = rendered.png;
    const dims = readPngDimensions(png);
    if (!dims || png.length > MAX_PNG_BYTES) png = await downscalePng(png, 1000);

    const up = await store.upload(key, png, { contentType: "image/png", upsert: true });
    if (up.error) log?.warn({ key }, "page png cache write failed"); // serve anyway
    return png;
  })().finally(() => inFlight.delete(key));

  inFlight.set(key, job);
  return job;
}

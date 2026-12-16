// ---- Path: /apps/api/src/services/ingest/pdf-extract.ts ----
import { Worker } from "node:worker_threads";
import { z } from "zod";
import { LIMITS } from "@tutor/shared";
import { AppError } from "../../lib/errors";
import { isPng, readPngDimensions } from "../../lib/png";
import type { WorkerJob } from "./pdf-worker"; // type-only: never executes the worker file

export interface ExtractedPage {
  page: number;
  text: string;
  /** true when the text layer is too thin (< MIN_TEXT_CHARS_PER_PAGE) → candidate for OCR */
  needsOcr: boolean;
  source: "text_layer" | "ocr";
  ocrConfidence?: number;
}
export interface ExtractResult {
  pageCount: number;
  pages: ExtractedPage[];
}
export interface RenderedPage {
  page: number;
  width: number;
  height: number;
  png: Buffer;
}

const MAX_CHARS_PER_PAGE_RAW = 60_000;
const DEFAULT_TIMEOUT_MS = 30_000; // S-04
const MAX_RENDER_PIXELS = 4_000_000; // S-05: 4 MP per page

/** Source run (tsx): ./pdf-worker.ts. Bundled run (tsup): dist/pdf-worker.js sits beside dist/server.js. */
function workerUrl(): URL {
  const here = import.meta.url;
  return new URL(here.endsWith(".ts") ? "./pdf-worker.ts" : "./pdf-worker.js", here);
}

// The worker may be compromised by a hostile PDF — treat its replies as untrusted input (S-48).
const ReplySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("error"),
    code: z.enum(["pdf_invalid", "pdf_encrypted", "pdf_too_many_pages", "pdf_unsafe"]),
    message: z.string().max(200),
  }),
  z.object({
    kind: z.literal("extract"),
    pageCount: z.number().int().min(1).max(1000),
    pages: z.array(z.object({ page: z.number().int().min(1), text: z.string().max(MAX_CHARS_PER_PAGE_RAW) })).max(1000),
  }),
  z.object({
    kind: z.literal("render"),
    pages: z
      .array(
        z.object({
          page: z.number().int().min(1),
          width: z.number().int().min(1).max(4096),
          height: z.number().int().min(1).max(4096),
          png: z.instanceof(Uint8Array),
        }),
      )
      .max(8),
  }),
]);
type Reply = z.infer<typeof ReplySchema>;

function runWorker(job: WorkerJob, timeoutMs: number): Promise<Reply> {
  return new Promise<Reply>((resolve, reject) => {
    const worker = new Worker(workerUrl(), {
      workerData: job,
      env: {}, // no API keys / service role in the parser's memory
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 512, maxYoungGenerationSizeMb: 64, stackSizeMb: 4 },
    });
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      fn();
    };
    const unsafe = () => new AppError("pdf_unsafe", { message: "PDF processing failed or timed out." });
    const timer = setTimeout(() => finish(() => reject(unsafe())), timeoutMs);
    worker.once("message", (raw: unknown) => {
      const parsed = ReplySchema.safeParse(raw);
      finish(() => (parsed.success ? resolve(parsed.data) : reject(unsafe())));
    });
    worker.once("error", () => finish(() => reject(unsafe()))); // incl. ERR_WORKER_OUT_OF_MEMORY
    worker.once("exit", () => finish(() => reject(unsafe()))); // exited without replying
  });
}

const copyBytes = (b: Uint8Array): Uint8Array => new Uint8Array(b); // structured clone of an owned copy

function throwIfError(reply: Reply): void {
  if (reply.kind === "error") throw new AppError(reply.code);
}

/** Text-layer extraction for every page. Scanned/thin pages are flagged `needsOcr`. */
export async function extractPdf(
  bytes: Uint8Array,
  opts: { maxPages: number; timeoutMs?: number; minTextChars?: number },
): Promise<ExtractResult> {
  const reply = await runWorker(
    { kind: "extract", data: copyBytes(bytes), maxPages: opts.maxPages, maxCharsPerPage: MAX_CHARS_PER_PAGE_RAW },
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  throwIfError(reply);
  if (reply.kind !== "extract") throw new AppError("pdf_unsafe");
  if (reply.pageCount > opts.maxPages) throw new AppError("pdf_too_many_pages");

  const min = opts.minTextChars ?? LIMITS.MIN_TEXT_CHARS_PER_PAGE;
  return {
    pageCount: reply.pageCount,
    pages: reply.pages.map((p) => ({ page: p.page, text: p.text, needsOcr: p.text.trim().length < min, source: "text_layer" as const })),
  };
}

/** Rasterise specific pages (OCR input, citation drawer). Long edge and pixel count are clamped inside the worker. */
export async function renderPdfPages(
  bytes: Uint8Array,
  pages: number[],
  opts: { maxLongEdge?: number; maxPixels?: number; timeoutMs?: number } = {},
): Promise<RenderedPage[]> {
  if (pages.length === 0) return [];
  if (pages.length > 8) throw new AppError("validation_failed");
  const reply = await runWorker(
    {
      kind: "render",
      data: copyBytes(bytes),
      pages,
      maxLongEdge: Math.min(opts.maxLongEdge ?? 1568, 2400),
      maxPixels: Math.min(opts.maxPixels ?? MAX_RENDER_PIXELS, MAX_RENDER_PIXELS),
    },
    opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  throwIfError(reply);
  if (reply.kind !== "render") throw new AppError("pdf_unsafe");

  return reply.pages.map((p) => {
    const png = Buffer.from(p.png.buffer, p.png.byteOffset, p.png.byteLength);
    const dims = readPngDimensions(png);
    if (!isPng(png) || !dims || dims.width * dims.height > MAX_RENDER_PIXELS * 1.1) throw new AppError("pdf_unsafe");
    return { page: p.page, width: dims.width, height: dims.height, png };
  });
}

// ---- Path: /apps/api/src/services/ingest/pdf-worker.ts ----
// Runs INSIDE a worker_thread (S-04). Only pdfjs + canvas live here. Started with env:{} so no secrets are in scope.
import { parentPort, workerData } from "node:worker_threads";
import { createCanvas } from "@napi-rs/canvas";

export type WorkerJob =
  | { kind: "extract"; data: Uint8Array; maxPages: number; maxCharsPerPage: number }
  | { kind: "render"; data: Uint8Array; pages: number[]; maxLongEdge: number; maxPixels: number };

export type WorkerReply =
  | { kind: "error"; code: "pdf_invalid" | "pdf_encrypted" | "pdf_too_many_pages" | "pdf_unsafe"; message: string }
  | { kind: "extract"; pageCount: number; pages: Array<{ page: number; text: string }> }
  | { kind: "render"; pages: Array<{ page: number; width: number; height: number; png: Uint8Array }> };

interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
  transform: number[];
  width: number;
  height: number;
}
interface PdfPage {
  getTextContent(p?: object): Promise<{ items: unknown[] }>;
  getViewport(p: { scale: number }): { width: number; height: number };
  render(p: object): { promise: Promise<void> };
  cleanup(): void;
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<PdfPage>;
  destroy(): Promise<void>;
}
interface PdfJs {
  getDocument(p: object): { promise: Promise<PdfDoc> };
}

const isTextItem = (x: unknown): x is PdfTextItem =>
  typeof x === "object" && x !== null && typeof (x as { str?: unknown }).str === "string" && Array.isArray((x as { transform?: unknown }).transform);

function fail(e: unknown): WorkerReply {
  const name = typeof e === "object" && e !== null ? String((e as { name?: unknown }).name) : "";
  if (name === "PasswordException") return { kind: "error", code: "pdf_encrypted", message: "encrypted" };
  return { kind: "error", code: "pdf_invalid", message: "unreadable pdf" };
}

function pageText(items: unknown[], maxChars: number): string {
  let out = "";
  let prev: { x: number; w: number; y: number } | null = null;
  for (const it of items) {
    if (!isTextItem(it) || it.str === "") {
      if (isTextItem(it) && it.hasEOL) out += "\n";
      continue;
    }
    const x = it.transform[4] ?? 0;
    const y = it.transform[5] ?? 0;
    const h = it.height || Math.abs(it.transform[3] ?? 10);
    // Gap-aware spacing: don't insert spaces inside split Bangla clusters, do insert between separate words.
    if (prev && Math.abs(prev.y - y) < h * 0.5 && x - (prev.x + prev.w) > h * 0.12 && !out.endsWith(" ") && !out.endsWith("\n")) out += " ";
    out += it.str;
    prev = { x, w: it.width, y };
    if (it.hasEOL) {
      out += "\n";
      prev = null;
    }
    if (out.length >= maxChars) break;
  }
  return out.slice(0, maxChars);
}

async function run(job: WorkerJob): Promise<WorkerReply> {
  const spec = "pdfjs-dist/legacy/build/pdf.mjs"; // variable specifier: no static type dependency, resolved at runtime
  const pdfjs = (await import(spec)) as PdfJs;

  let doc: PdfDoc;
  try {
    doc = await pdfjs.getDocument({
      data: job.data,
      isEvalSupported: false,
      enableXfa: false,
      disableFontFace: true,
      useSystemFonts: false,
      disableAutoFetch: true,
      disableStream: true,
      stopAtErrors: false,
      verbosity: 0,
      maxImageSize: 16_000_000,
    }).promise;
  } catch (e) {
    return fail(e);
  }

  try {
    if (job.kind === "extract") {
      if (doc.numPages > job.maxPages) return { kind: "error", code: "pdf_too_many_pages", message: "too many pages" };
      const pages: Array<{ page: number; text: string }> = [];
      for (let n = 1; n <= doc.numPages; n++) {
        let text = "";
        try {
          const page = await doc.getPage(n);
          text = pageText((await page.getTextContent({})).items, job.maxCharsPerPage);
          page.cleanup();
        } catch {
          text = ""; // unreadable page → empty → becomes an OCR candidate
        }
        pages.push({ page: n, text });
      }
      return { kind: "extract", pageCount: doc.numPages, pages };
    }

    const out: Array<{ page: number; width: number; height: number; png: Uint8Array }> = [];
    for (const n of job.pages) {
      if (!Number.isInteger(n) || n < 1 || n > doc.numPages) continue;
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 }); // dimensions only; nothing allocated yet (S-05)
      const longEdge = Math.max(base.width, base.height, 1);
      const byEdge = job.maxLongEdge / longEdge;
      const byPixels = Math.sqrt(job.maxPixels / Math.max(1, base.width * base.height));
      const scale = Math.min(2, byEdge, byPixels);
      const viewport = page.getViewport({ scale: Math.max(0.02, scale) });
      const width = Math.max(1, Math.floor(viewport.width));
      const height = Math.max(1, Math.floor(viewport.height));
      const canvas = createCanvas(width, height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;
      const png = new Uint8Array(canvas.toBuffer("image/png")); // copy → own ArrayBuffer, safe to transfer
      page.cleanup();
      out.push({ page: n, width, height, png });
    }
    return { kind: "render", pages: out };
  } catch {
    return { kind: "error", code: "pdf_unsafe", message: "processing failed" };
  } finally {
    await doc.destroy().catch(() => undefined);
  }
}

if (!parentPort) throw new Error("pdf-worker must run inside a worker_thread");
const port = parentPort;
run(workerData as WorkerJob)
  .then((reply) => {
    const transfer = reply.kind === "render" ? reply.pages.map((p) => p.png.buffer as ArrayBuffer) : [];
    port.postMessage(reply, transfer);
  })
  .catch(() => port.postMessage({ kind: "error", code: "pdf_unsafe", message: "processing failed" } satisfies WorkerReply));

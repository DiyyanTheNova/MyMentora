// ---- Path: apps/web/src/lib/files/extract-client.ts ----
// CSP-safe browser study-file parser (PDF via self-hosted pdfjs worker, TXT, DOCX, PPTX) + local TF-IDF RAG.
// Zero external CDNs (`GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"`).
import {
  getCachedStudyDocument,
  saveCachedStudyDocument,
  type CachedStudyChunk,
  type CachedStudyDocument,
} from "../storage/file-cache";

export const MAX_CLIENT_TEXT_CHARS = 50_000;
export const MAX_CLIENT_CHUNKS = 60;
const TARGET_CHUNK_CHARS = 1000;
const MAX_CHUNK_CHARS = 1200;
const SCANNED_PAGE_CHAR_THRESHOLD = 30;
const MAX_ZIP_ENTRY_BYTES = 5 * 1024 * 1024;

export type ExtractedPageInput = { page: number; text: string };

const STOP_WORDS = new Set([
  "the", "a", "an", "of", "and", "or", "to", "in", "is", "are", "was", "were", "be", "been",
  "it", "this", "that", "for", "on", "with", "as", "at", "by", "from", "what", "how", "why",
  "does", "do", "did", "can", "could", "will", "would", "about", "into", "over",
]);

function normalizeText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Splits extracted pages into ~800–1200 character chunks capped at 50,000 total chars and 60 chunks. */
export function chunkExtractedPages(pages: readonly ExtractedPageInput[]): {
  text: string;
  chunks: CachedStudyChunk[];
} {
  const chunks: CachedStudyChunk[] = [];
  let totalChars = 0;

  for (const p of pages) {
    const clean = normalizeText(p.text);
    if (!clean) continue;
    const paragraphs = clean.split(/\n{2,}/);
    let current = "";

    const flush = () => {
      const trimmed = current.trim();
      if (!trimmed || chunks.length >= MAX_CLIENT_CHUNKS || totalChars >= MAX_CLIENT_TEXT_CHARS) return;
      const remaining = MAX_CLIENT_TEXT_CHARS - totalChars;
      const slice = trimmed.length > remaining ? trimmed.slice(0, remaining) : trimmed;
      if (slice.trim().length === 0) return;
      chunks.push({ index: chunks.length, page: Math.max(1, p.page), text: slice.trim() });
      totalChars += slice.length;
      current = "";
    };

    for (const para of paragraphs) {
      if (chunks.length >= MAX_CLIENT_CHUNKS || totalChars >= MAX_CLIENT_TEXT_CHARS) break;
      if (para.length > MAX_CHUNK_CHARS) {
        if (current) flush();
        for (let offset = 0; offset < para.length; offset += TARGET_CHUNK_CHARS) {
          current = para.slice(offset, offset + MAX_CHUNK_CHARS);
          flush();
          if (chunks.length >= MAX_CLIENT_CHUNKS || totalChars >= MAX_CLIENT_TEXT_CHARS) break;
        }
        continue;
      }
      const next = current ? `${current}\n\n${para}` : para;
      if (next.length > MAX_CHUNK_CHARS && current) {
        flush();
        current = para;
      } else {
        current = next;
      }
    }
    if (current) flush();
    if (chunks.length >= MAX_CLIENT_CHUNKS || totalChars >= MAX_CLIENT_TEXT_CHARS) break;
  }

  const text = chunks.map((c) => c.text).join("\n\n").slice(0, MAX_CLIENT_TEXT_CHARS);
  return { text, chunks };
}

function tokenize(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

/** Pure TF-IDF keyword retrieval over cached document chunks. */
export function retrieveLocalChunksFromArray(
  chunks: readonly CachedStudyChunk[],
  query: string,
  topK = 4,
): CachedStudyChunk[] {
  const qTerms = [...new Set(tokenize(query))];
  if (chunks.length === 0 || qTerms.length === 0 || topK <= 0) return [];

  const docTerms = chunks.map((c) => {
    const tokens = tokenize(c.text);
    const counts = new Map<string, number>();
    for (const tok of tokens) counts.set(tok, (counts.get(tok) ?? 0) + 1);
    return { total: Math.max(1, tokens.length), counts };
  });

  const df = new Map<string, number>();
  for (const term of qTerms) {
    let count = 0;
    for (const d of docTerms) if (d.counts.has(term)) count += 1;
    df.set(term, count);
  }

  const scored = chunks
    .map((chunk, i) => {
      const dt = docTerms[i]!;
      let score = 0;
      let matched = 0;
      for (const term of qTerms) {
        const tf = dt.counts.get(term) ?? 0;
        if (tf === 0) continue;
        matched += 1;
        const idf = Math.log(1 + chunks.length / Math.max(1, df.get(term) ?? 1));
        score += (tf / dt.total) * idf;
      }
      return { chunk, score, matched };
    })
    .filter((s) => s.matched > 0)
    .sort((a, b) => b.score - a.score || a.chunk.page - b.chunk.page || a.chunk.index - b.chunk.index);

  return scored.slice(0, topK).map((s) => s.chunk);
}

/** Looks up a cached IndexedDB study file by SHA-256 docId and returns the top-K relevant excerpts. */
export async function retrieveLocalChunks(
  docId: string,
  query: string,
  topK = 4,
): Promise<CachedStudyChunk[]> {
  const doc = await getCachedStudyDocument(docId);
  if (!doc) return [];
  return retrieveLocalChunksFromArray(doc.chunks, query, topK);
}

async function sha256HexBuffer(buf: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return `fallback-${buf.byteLength}-${Date.now()}`;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractXmlText(xml: string): string {
  const withBreaks = xml
    .replace(/<\/(?:w:p|a:p)>/gi, "\n\n")
    .replace(/<w:br\b[^>]*\/?>|<a:br\b[^>]*\/?>/gi, "\n");
  const texts: string[] = [];
  const re = /<(?:w:t|a:t)(?:\s[^>]*)?>([\s\S]*?)<\/(?:w:t|a:t)>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(withBreaks)) !== null) {
    texts.push(decodeXmlEntities(m[1] ?? ""));
  }
  return normalizeText(texts.join(" "));
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("decompression_unavailable");
  }
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([compressed.slice().buffer as ArrayBuffer]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function readZipXmlEntries(buf: ArrayBuffer, matchEntry: (name: string) => boolean): Promise<Array<{ name: string; text: string }>> {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const dec = new TextDecoder("utf-8");

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const minPos = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minPos; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error("invalid_zip");

  const cdEntries = view.getUint16(eocdOffset + 10, true);
  let cdPos = view.getUint32(eocdOffset + 16, true);
  const out: Array<{ name: string; text: string }> = [];

  for (let i = 0; i < Math.min(cdEntries, 200); i += 1) {
    if (cdPos + 46 > bytes.length || view.getUint32(cdPos, true) !== 0x02014b50) break;
    const method = view.getUint16(cdPos + 10, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const uncompSize = view.getUint32(cdPos + 24, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOffset = view.getUint32(cdPos + 42, true);

    const name = dec.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    if (!matchEntry(name)) continue;
    if (uncompSize > MAX_ZIP_ENTRY_BYTES || localOffset + 30 > bytes.length) continue;

    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > bytes.length) continue;

    const slice = bytes.subarray(dataStart, dataEnd);
    const raw = method === 0 ? slice : method === 8 ? await inflateRawBytes(slice) : null;
    if (!raw || raw.byteLength > MAX_ZIP_ENTRY_BYTES) continue;
    out.push({ name, text: dec.decode(raw) });
  }
  return out;
}

async function extractPdfPages(
  buf: ArrayBuffer,
  onProgress?: (msg: string, pct: number) => void,
): Promise<{ pages: ExtractedPageInput[]; pageCount: number; needsServerOcr: boolean }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buf.slice(0)),
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const pages: ExtractedPageInput[] = [];
  let lowTextPages = 0;

  try {
    const limit = Math.min(pageCount, 80);
    for (let p = 1; p <= limit; p += 1) {
      onProgress?.(`Reading page ${p} of ${limit}...`, Math.round((p / limit) * 100));
      const page = await pdf.getPage(p);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ");
      const clean = normalizeText(text);
      if (clean.length < SCANNED_PAGE_CHAR_THRESHOLD) lowTextPages += 1;
      pages.push({ page: p, text: clean });
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }

  const totalTextLen = pages.reduce((sum, p) => sum + p.text.length, 0);
  const needsServerOcr = totalTextLen < SCANNED_PAGE_CHAR_THRESHOLD || (pageCount > 0 && lowTextPages === pageCount);
  return { pages, pageCount, needsServerOcr };
}

/**
 * Extracts text from PDF, TXT, DOCX, or PPTX locally in the browser and caches chunks in IndexedDB.
 * Returns `null` for image files or when extraction fails so the caller falls back cleanly to server upload.
 */
export async function extractStudyFileInBrowser(
  file: File,
  onProgress?: (msg: string, pct: number) => void,
): Promise<CachedStudyDocument | null> {
  const lower = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || lower.endsWith(".pdf");
  const isTxt = file.type === "text/plain" || lower.endsWith(".txt");
  const isDocx = lower.endsWith(".docx") || file.type.includes("wordprocessingml.document");
  const isPptx = lower.endsWith(".pptx") || file.type.includes("presentationml.presentation");
  if (!isPdf && !isTxt && !isDocx && !isPptx) return null;

  const buf = await file.arrayBuffer();
  const id = await sha256HexBuffer(buf);

  const cached = await getCachedStudyDocument(id);
  if (cached && cached.chunks.length > 0 && !cached.needsServerOcr) {
    return cached;
  }

  try {
    let pages: ExtractedPageInput[] = [];
    let pageCount = 1;
    let needsServerOcr = false;

    if (isPdf) {
      const pdfRes = await extractPdfPages(buf, onProgress);
      pages = pdfRes.pages;
      pageCount = pdfRes.pageCount;
      needsServerOcr = pdfRes.needsServerOcr;
    } else if (isTxt) {
      onProgress?.("Reading text file...", 60);
      const raw = new TextDecoder("utf-8").decode(buf);
      const clean = normalizeText(raw);
      pageCount = Math.max(1, Math.ceil(clean.length / 3000));
      for (let i = 0; i < pageCount; i += 1) {
        pages.push({ page: i + 1, text: clean.slice(i * 3000, (i + 1) * 3000) });
      }
    } else if (isDocx) {
      onProgress?.("Reading DOCX content...", 60);
      const entries = await readZipXmlEntries(buf, (n) => n === "word/document.xml");
      const rawText = extractXmlText(entries[0]?.text ?? "");
      pageCount = Math.max(1, Math.ceil(rawText.length / 3000));
      for (let i = 0; i < pageCount; i += 1) {
        pages.push({ page: i + 1, text: rawText.slice(i * 3000, (i + 1) * 3000) });
      }
    } else if (isPptx) {
      onProgress?.("Reading slides...", 60);
      const entries = await readZipXmlEntries(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n));
      entries.sort((a, b) => {
        const na = Number.parseInt(a.name.match(/(\d+)/)?.[1] ?? "0", 10);
        const nb = Number.parseInt(b.name.match(/(\d+)/)?.[1] ?? "0", 10);
        return na - nb;
      });
      pageCount = Math.max(1, entries.length);
      pages = entries.map((entry, idx) => ({ page: idx + 1, text: extractXmlText(entry.text) }));
    }

    const { text, chunks } = chunkExtractedPages(pages);
    const doc: CachedStudyDocument = {
      id,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      pageCount,
      extractedText: text,
      chunks,
      ...(needsServerOcr ? { needsServerOcr: true } : {}),
      createdAt: Date.now(),
    };

    if (chunks.length > 0 && !needsServerOcr) {
      await saveCachedStudyDocument(doc);
    }
    return doc;
  } catch {
    return null;
  }
}

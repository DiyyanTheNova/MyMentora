// ---- Path: /apps/api/src/services/ingest/study-file.ts ----
import { inflateRawSync } from "node:zlib";
import sharp from "sharp";
import { LIMITS, type StudyFileKind } from "@tutor/shared";
import { AppError } from "../../lib/errors";
import { sha256Hex } from "../../lib/hash";
import { Semaphore } from "../../lib/semaphore";
import { sanitizeText, type InjectionFlag } from "./sanitize";

const MAX_ZIP_ENTRIES = 100;
const MAX_ZIP_ENTRY_UNCOMPRESSED = 5 * 1024 * 1024; // 5 MB max uncompressed XML entry
const MAX_ZIP_TOTAL_UNCOMPRESSED = 5 * 1024 * 1024; // 5 MB max total extracted XML (Render 512 MB safe)
const MAX_ZIP_RATIO = 100;
const MAX_EXTRACTED_CHARS = 50_000;
const MAX_IMAGE_PIXELS = 40_000_000;
const MAX_IMAGE_LONG_EDGE = 1568;
const TEXT_PAGE_TARGET_CHARS = 3000;

/** Enforces INGEST_CONCURRENCY=1 for non-PDF file extraction/normalization under Render Free 512 MB RAM. */
const ingestSemaphore = new Semaphore(LIMITS.INGEST_CONCURRENCY, 2);

export function runWithIngestSlot<T>(fn: () => Promise<T>): Promise<T> {
  return ingestSemaphore.run(fn);
}

export interface ExtractedStudyPage {
  page: number;
  text: string;
  flags: InjectionFlag[];
  injectionSuspected: boolean;
}

export interface StudyTextResult {
  kind: "txt" | "docx" | "pptx";
  sha256: string;
  pageCount: number;
  injectionSuspected: boolean;
  pages: ExtractedStudyPage[];
}

export interface NormalizedImageResult {
  sha256: string;
  png: Buffer;
}

function isPdfMagic(buf: Uint8Array): boolean {
  if (buf.length < 5) return false;
  return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d; // %PDF-
}

function isZipMagic(buf: Uint8Array): boolean {
  if (buf.length < 4) return false;
  return buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
}

function isJpegMagic(buf: Uint8Array): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isPngMagic(buf: Uint8Array): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isWebpMagic(buf: Uint8Array): boolean {
  return (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  );
}

function fileExtension(filename?: string): string {
  if (!filename) return "";
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

/**
 * Classifies an uploaded study file using magic bytes + extension/MIME.
 * Throws typed AppError for empty, oversized (>15 MB), or unsupported files.
 */
export function detectStudyFileKind(
  bytes: Uint8Array,
  filename?: string,
  contentType?: string,
): StudyFileKind {
  if (bytes.byteLength === 0) {
    throw new AppError("file_invalid", { message: "That file is empty." });
  }
  if (bytes.byteLength > LIMITS.STUDY_FILE_MAX_BYTES) {
    const mb = Math.round(LIMITS.STUDY_FILE_MAX_BYTES / (1024 * 1024));
    throw new AppError("file_too_large", { message: `File exceeds ${mb} MB limit.` });
  }

  const ext = fileExtension(filename);
  const mime = (contentType ?? "").toLowerCase().split(";")[0]?.trim() ?? "";

  if (isPdfMagic(bytes) || ext === ".pdf" || mime === "application/pdf") {
    return "pdf";
  }

  if (
    isJpegMagic(bytes) ||
    isPngMagic(bytes) ||
    isWebpMagic(bytes) ||
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    ext === ".jpg" ||
    ext === ".jpeg" ||
    ext === ".png" ||
    ext === ".webp"
  ) {
    return "image";
  }

  if (
    ext === ".docx" ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    if (!isZipMagic(bytes)) {
      throw new AppError("file_invalid", { message: "That DOCX file appears corrupted." });
    }
    return "docx";
  }

  if (
    ext === ".pptx" ||
    mime === "application/vnd.openxmlformats-officedocument.presentationml.presentation"
  ) {
    if (!isZipMagic(bytes)) {
      throw new AppError("file_invalid", { message: "That PPTX file appears corrupted." });
    }
    return "pptx";
  }

  if (ext === ".txt" || mime === "text/plain") {
    return "txt";
  }

  throw new AppError("file_unsupported", {
    message: "Unsupported file format. Please upload PDF, DOCX, PPTX, TXT, JPG, PNG, or WebP.",
  });
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function isSafeZipEntryName(name: string): boolean {
  if (!name || name.length > 260) return false;
  if (name.startsWith("/") || name.startsWith("\\") || name.includes("..") || name.includes("\0")) {
    return false;
  }
  return true;
}

/**
 * Pure-Node minimal ZIP reader using Central Directory + bounded zlib inflate.
 * Zero disk writes, strict zip-bomb guards (entry count, entry size, total size, compression ratio).
 */
export function readZipXmlEntries(
  buf: Buffer,
  matcher: (entryName: string) => boolean,
): Map<string, string> {
  if (buf.length < 22 || !isZipMagic(buf)) {
    throw new AppError("file_invalid", { message: "Invalid or corrupted Office archive." });
  }

  // Locate End of Central Directory (EOCD) within trailing 64KB + 22 bytes
  const minEocdOffset = Math.max(0, buf.length - 65_557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minEocdOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new AppError("file_invalid", { message: "Corrupted Office archive (missing directory)." });
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0 || totalEntries > MAX_ZIP_ENTRIES) {
    throw new AppError("file_invalid", { message: "Office archive exceeds safe entry limit." });
  }
  if (cdOffset + cdSize > buf.length) {
    throw new AppError("file_invalid", { message: "Corrupted Office archive directory bounds." });
  }

  const out = new Map<string, string>();
  let totalDecompressed = 0;
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new AppError("file_invalid", { message: "Corrupted Office archive entry header." });
    }

    const compression = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const uncompressedSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);

    const nameStart = pos + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buf.length) {
      throw new AppError("file_invalid", { message: "Truncated Office archive entry name." });
    }
    const name = buf.subarray(nameStart, nameEnd).toString("utf8");
    pos = nameEnd + extraLen + commentLen;

    if (!isSafeZipEntryName(name) || !matcher(name)) continue;

    if (uncompressedSize > MAX_ZIP_ENTRY_UNCOMPRESSED) {
      throw new AppError("file_invalid", { message: "Office XML entry exceeds safe size limit." });
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_ZIP_RATIO && uncompressedSize > 64_000) {
      throw new AppError("file_invalid", { message: "Office archive rejected due to excessive compression ratio." });
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new AppError("file_invalid", { message: "Corrupted Office local file header." });
    }

    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new AppError("file_invalid", { message: "Truncated Office entry payload." });
    }

    const rawSlice = buf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (compression === 0) {
      data = rawSlice;
    } else if (compression === 8) {
      try {
        data = inflateRawSync(rawSlice, { maxOutputLength: MAX_ZIP_ENTRY_UNCOMPRESSED });
      } catch {
        throw new AppError("file_invalid", { message: "Failed to decompress Office XML entry." });
      }
    } else {
      throw new AppError("file_invalid", { message: "Unsupported Office archive compression method." });
    }

    totalDecompressed += data.byteLength;
    if (totalDecompressed > MAX_ZIP_TOTAL_UNCOMPRESSED) {
      throw new AppError("file_invalid", { message: "Office archive decompressed content exceeds limit." });
    }

    out.set(name, data.toString("utf8"));
  }

  return out;
}

function paginateText(rawText: string, maxPages: number): string[] {
  const normalized = rawText.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const explicitSections = normalized
    .split(/\f+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const pages: string[] = [];
  for (const section of explicitSections) {
    if (pages.length >= maxPages) break;
    if (section.length <= TEXT_PAGE_TARGET_CHARS) {
      pages.push(section);
      continue;
    }
    const paragraphs = section.split(/\n{2,}/);
    let cur = "";
    for (const para of paragraphs) {
      const p = para.trim();
      if (!p) continue;
      if (cur && cur.length + p.length + 2 > TEXT_PAGE_TARGET_CHARS) {
        pages.push(cur);
        cur = "";
        if (pages.length >= maxPages) break;
      }
      if (p.length > TEXT_PAGE_TARGET_CHARS) {
        for (let i = 0; i < p.length && pages.length < maxPages; i += TEXT_PAGE_TARGET_CHARS) {
          pages.push(p.slice(i, i + TEXT_PAGE_TARGET_CHARS));
        }
      } else {
        cur = cur ? `${cur}\n\n${p}` : p;
      }
    }
    if (cur && pages.length < maxPages) pages.push(cur);
  }
  return pages.slice(0, maxPages);
}

function extractXmlParagraphText(xml: string, paraCloseTag: string, textTagPattern: RegExp): string {
  const paras = xml.split(paraCloseTag);
  const lines: string[] = [];
  for (const chunk of paras) {
    const withBreaks = chunk
      .replace(/<w:tab\b[^/]*\/>/g, "\t")
      .replace(/<(?:w|a):br\b[^/]*\/>/g, "\n");
    const runs: string[] = [];
    for (const m of withBreaks.matchAll(textTagPattern)) {
      const inner = m[1];
      if (inner !== undefined) runs.push(decodeXmlEntities(inner));
    }
    const line = runs.join("").trim();
    if (line.length > 0) lines.push(line);
  }
  return lines.join("\n\n");
}

function sanitizePages(rawPages: string[], kindLabel: string): ExtractedStudyPage[] {
  const pages: ExtractedStudyPage[] = [];
  let totalChars = 0;
  for (let i = 0; i < rawPages.length; i += 1) {
    const remaining = MAX_EXTRACTED_CHARS - totalChars;
    if (remaining <= 0) break;
    const raw = rawPages[i] ?? "";
    const s = sanitizeText(raw, { maxChars: remaining });
    if (s.text.length === 0) continue;
    totalChars += s.text.length;
    pages.push({
      page: pages.length + 1,
      text: s.text,
      flags: s.flags,
      injectionSuspected: s.injectionSuspected,
    });
  }
  if (pages.length === 0) {
    throw new AppError("file_invalid", { message: `No readable text found in that ${kindLabel} file.` });
  }
  return pages;
}

export function extractTxtStudyFile(bytes: Uint8Array, maxPages: number): StudyTextResult {
  const buf = Buffer.from(bytes);
  // Reject obvious binary payloads masquerading as .txt
  if (buf.subarray(0, Math.min(buf.length, 4096)).includes(0)) {
    throw new AppError("file_invalid", { message: "That TXT file contains binary data." });
  }
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    throw new AppError("file_invalid", { message: "That TXT file is not valid UTF-8 text." });
  }
  const pages = sanitizePages(paginateText(decoded, maxPages), "TXT");
  return {
    kind: "txt",
    sha256: sha256Hex(buf),
    pageCount: pages.length,
    injectionSuspected: pages.some((p) => p.injectionSuspected),
    pages,
  };
}

export function extractDocxStudyFile(bytes: Uint8Array, maxPages: number): StudyTextResult {
  const buf = Buffer.from(bytes);
  const entries = readZipXmlEntries(buf, (name) => name === "word/document.xml");
  const docXml = entries.get("word/document.xml");
  if (!docXml) {
    throw new AppError("file_invalid", { message: "That DOCX file is missing word/document.xml." });
  }
  const text = extractXmlParagraphText(docXml, "</w:p>", /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g);
  const pages = sanitizePages(paginateText(text, maxPages), "DOCX");
  return {
    kind: "docx",
    sha256: sha256Hex(buf),
    pageCount: pages.length,
    injectionSuspected: pages.some((p) => p.injectionSuspected),
    pages,
  };
}

export function extractPptxStudyFile(bytes: Uint8Array, maxPages: number): StudyTextResult {
  const buf = Buffer.from(bytes);
  const entries = readZipXmlEntries(buf, (name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name));
  const slideNames = [...entries.keys()].sort((a, b) => {
    const na = Number.parseInt(a.match(/slide(\d+)\.xml$/i)?.[1] ?? "0", 10);
    const nb = Number.parseInt(b.match(/slide(\d+)\.xml$/i)?.[1] ?? "0", 10);
    return na - nb;
  });
  if (slideNames.length === 0) {
    throw new AppError("file_invalid", { message: "That PPTX file has no readable slides." });
  }
  const rawSlides: string[] = [];
  for (const name of slideNames.slice(0, maxPages)) {
    const xml = entries.get(name) ?? "";
    const slideText = extractXmlParagraphText(xml, "</a:p>", /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g);
    if (slideText.trim().length > 0) rawSlides.push(slideText);
  }
  const pages = sanitizePages(rawSlides, "PPTX");
  return {
    kind: "pptx",
    sha256: sha256Hex(buf),
    pageCount: pages.length,
    injectionSuspected: pages.some((p) => p.injectionSuspected),
    pages,
  };
}

export function extractStudyFileText(
  kind: "txt" | "docx" | "pptx",
  bytes: Uint8Array,
  maxPages: number,
): StudyTextResult {
  if (kind === "txt") return extractTxtStudyFile(bytes, maxPages);
  if (kind === "docx") return extractDocxStudyFile(bytes, maxPages);
  return extractPptxStudyFile(bytes, maxPages);
}

/**
 * Validates JPG/PNG/WebP magic bytes and decodes via sharp into a resized PNG
 * suitable for Supabase's `lesson-pdfs` bucket (`image/png`) and Vision OCR.
 */
export async function normalizeStudyImage(bytes: Uint8Array): Promise<NormalizedImageResult> {
  if (!isJpegMagic(bytes) && !isPngMagic(bytes) && !isWebpMagic(bytes)) {
    throw new AppError("image_invalid", { message: "That image isn't a valid JPG, PNG, or WebP file." });
  }
  try {
    const input = Buffer.from(bytes);
    const png = await sharp(input, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: "error" })
      .rotate()
      .resize({
        width: MAX_IMAGE_LONG_EDGE,
        height: MAX_IMAGE_LONG_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 6 })
      .toBuffer();
    if (png.byteLength === 0) {
      throw new AppError("image_invalid", { message: "Could not decode that image." });
    }
    return { sha256: sha256Hex(input), png };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("image_invalid", { message: "That image could not be read. Try another JPG, PNG, or WebP." });
  }
}

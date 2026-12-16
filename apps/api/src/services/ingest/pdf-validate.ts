// ---- Path: /apps/api/src/services/ingest/pdf-validate.ts ----
import { LIMITS } from "@tutor/shared";
import { AppError } from "../../lib/errors";
import { sha256Hex } from "../../lib/hash";

export interface PdfValidationResult {
  bytes: number;
  sha256: string;
  version: string;
}

const VERSION_RE = /^%PDF-(1\.[0-7]|2\.0)/;
// A PDF name ends at whitespace or a delimiter; this stops "/JS" matching "/JSX" or "/Launch" matching "/Launcher".
const NAME_END = String.raw`(?![^\s/<>\[\]()%{}])`;
const ENCRYPT_RE = new RegExp(String.raw`/Encrypt${NAME_END}`);
const UNSAFE_RE = new RegExp(String.raw`/(?:JavaScript|JS|Launch|EmbeddedFile|OpenAction)${NAME_END}`);

/** Guest vs permanent-account page cap (S-02). */
export const maxPagesFor = (isAnonymous: boolean): number =>
  isAnonymous ? LIMITS.PDF_MAX_PAGES_GUEST : LIMITS.PDF_MAX_PAGES_USER;

export function assertPageCount(pageCount: number, isAnonymous: boolean): void {
  if (pageCount > maxPagesFor(isAnonymous)) throw new AppError("pdf_too_many_pages");
}

/**
 * S-01/S-02/S-03. Pure byte checks — never trusts filename or Content-Type.
 * Defense in depth: we never execute or serve PDFs; the scan just refuses obviously active/encrypted files.
 */
export function validatePdf(input: Uint8Array, opts: { maxBytes?: number } = {}): PdfValidationResult {
  const maxBytes = opts.maxBytes ?? LIMITS.PDF_MAX_BYTES;
  if (input.length === 0) throw new AppError("pdf_invalid");
  if (input.length > maxBytes) throw new AppError("pdf_too_large");

  const buf = Buffer.from(input.buffer, input.byteOffset, input.byteLength);

  const head = buf.toString("latin1", 0, 8);
  const m = VERSION_RE.exec(head);
  if (!m) throw new AppError("pdf_invalid"); // must start with %PDF-1.0…1.7 / 2.0 at offset 0

  const tail = buf.toString("latin1", Math.max(0, buf.length - 2048));
  if (!tail.includes("%%EOF")) throw new AppError("pdf_invalid");

  // Decode #XX name escapes so "/J#61vaScript" cannot hide from the scan.
  const text = buf.toString("latin1").replace(/#([0-9a-fA-F]{2})/g, (_s, h: string) => String.fromCharCode(parseInt(h, 16)));

  if (ENCRYPT_RE.test(text)) throw new AppError("pdf_encrypted");
  if (UNSAFE_RE.test(text)) throw new AppError("pdf_unsafe");

  return { bytes: buf.length, sha256: sha256Hex(buf), version: m[1] ?? "" };
}

// ---- Path: /apps/api/src/lib/errors.ts ----
import type { ErrorCode } from "@tutor/shared";

export const DEFAULT_STATUS: Record<ErrorCode, number> = {
  validation_failed: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  pdf_invalid: 422,
  pdf_too_large: 413,
  pdf_too_many_pages: 422,
  pdf_encrypted: 422,
  pdf_unsafe: 422,
  image_invalid: 422,
  audio_invalid: 422,
  file_unsupported: 422,
  file_invalid: 422,
  file_too_large: 413,
  rate_limited: 429,
  quota_exceeded: 429,
  capacity: 503,
  ai_unavailable: 503,
  ai_invalid_output: 502,
  generation_failed: 500,
};

/** Safe, generic, user-facing text. Real UI strings come from `message_key` on the client. */
export const PUBLIC_MESSAGES: Record<ErrorCode, string> = {
  validation_failed: "The request was not valid.",
  unauthorized: "Please sign in again.",
  forbidden: "You are not allowed to do that.",
  not_found: "Not found.",
  conflict: "That conflicts with the current state.",
  pdf_invalid: "That file is not a valid PDF.",
  pdf_too_large: "That PDF is too large.",
  pdf_too_many_pages: "That PDF has too many pages.",
  pdf_encrypted: "Password-protected PDFs are not supported.",
  pdf_unsafe: "That PDF could not be processed safely.",
  image_invalid: "That image is not valid.",
  audio_invalid: "That audio is not valid.",
  file_unsupported: "Unsupported file format. Please upload PDF, DOCX, PPTX, TXT, JPG, PNG, or WebP.",
  file_invalid: "That file could not be read or appears corrupted.",
  file_too_large: "That file exceeds the 10 MB limit.",
  rate_limited: "Too many requests. Please slow down.",
  quota_exceeded: "Daily limit reached. Please try again tomorrow.",
  capacity: "The service is busy. Please try again shortly.",
  ai_unavailable: "The AI service is unavailable right now.",
  ai_invalid_output: "The AI produced an unusable answer. Please try again.",
  generation_failed: "Something went wrong.",
};

const RETRYABLE: ReadonlySet<ErrorCode> = new Set(["rate_limited", "capacity", "ai_unavailable", "ai_invalid_output"]);

export interface AppErrorOptions {
  status?: number;
  retryable?: boolean;
  messageKey?: string;
  message?: string;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly messageKey: string;

  constructor(code: ErrorCode, opts: AppErrorOptions = {}) {
    super(opts.message ?? PUBLIC_MESSAGES[code], opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = "AppError";
    this.code = code;
    this.status = opts.status ?? DEFAULT_STATUS[code];
    this.retryable = opts.retryable ?? RETRYABLE.has(code);
    this.messageKey = (opts.messageKey ?? `err.${code}`).slice(0, 64);
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;

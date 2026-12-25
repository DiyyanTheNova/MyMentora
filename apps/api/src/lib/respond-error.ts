// ---- Path: /apps/api/src/lib/respond-error.ts ----
import type { FastifyReply, FastifyRequest } from "fastify";
import type { ApiError, ErrorCode } from "@tutor/shared";
import { ProviderError } from "../services/ai/provider";

const STATUS: Record<ErrorCode, number> = {
  validation_failed: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  pdf_invalid: 400,
  pdf_too_large: 413,
  pdf_too_many_pages: 400,
  pdf_encrypted: 400,
  pdf_unsafe: 400,
  image_invalid: 400,
  audio_invalid: 400,
  file_unsupported: 422,
  file_invalid: 422,
  file_too_large: 413,
  rate_limited: 429,
  quota_exceeded: 429,
  capacity: 503,
  ai_unavailable: 503,
  ai_invalid_output: 502,
  generation_failed: 502,
};

const MESSAGES: Record<ErrorCode, string> = {
  validation_failed: "The request was not valid.",
  unauthorized: "Please sign in again.",
  forbidden: "That action is not available yet.",
  not_found: "We could not find that.",
  conflict: "That request is already in progress or cannot run right now.",
  pdf_invalid: "That PDF could not be read.",
  pdf_too_large: "That file is too large.",
  pdf_too_many_pages: "That PDF has too many pages.",
  pdf_encrypted: "That PDF is password protected.",
  pdf_unsafe: "That PDF contains content we cannot open.",
  image_invalid: "That image could not be used.",
  audio_invalid: "That audio could not be used.",
  file_unsupported: "Unsupported file format. Please upload PDF, DOCX, PPTX, TXT, JPG, PNG, or WebP.",
  file_invalid: "That file could not be read or appears corrupted.",
  file_too_large: "That file exceeds the 10 MB limit.",
  rate_limited: "Too many requests. Please wait a moment.",
  quota_exceeded: "You have reached today's limit.",
  capacity: "The service is busy. Please try again shortly.",
  ai_unavailable: "The tutor is temporarily unavailable.",
  ai_invalid_output: "The tutor produced an unusable answer. Please try again.",
  generation_failed: "Something went wrong. Please try again.",
};

const RETRYABLE: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "rate_limited",
  "capacity",
  "ai_unavailable",
  "ai_invalid_output",
  "generation_failed",
]);

export function errorBody(code: ErrorCode, requestId: string): ApiError {
  return {
    error: {
      code,
      message: MESSAGES[code],
      message_key: `error.${code}`,
      request_id: requestId.slice(0, 64),
      retryable: RETRYABLE.has(code),
    },
  };
}

export function sseErrorData(code: ErrorCode): { code: ErrorCode; message_key: string; retryable: boolean } {
  return { code, message_key: `error.${code}`, retryable: RETRYABLE.has(code) };
}

/** S-44: generic bodies only — never provider text, stacks or SQL. */
export function sendError(
  reply: FastifyReply,
  request: FastifyRequest,
  code: ErrorCode,
  status: number = STATUS[code],
): FastifyReply {
  return reply.status(status).send(errorBody(code, request.id));
}

/** Maps anything thrown by the AI layer to a public error code. */
export function providerErrorCode(err: unknown): ErrorCode {
  if (err instanceof ProviderError) {
    if (err.kind === "invalid_output") return "ai_invalid_output";
    if (err.kind === "bad_request") return "generation_failed";
    return "ai_unavailable";
  }
  return "generation_failed";
}

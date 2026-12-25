// ---- Path: apps/web/src/lib/errors/api-client-error.ts ----
import type { ErrorCode } from "@tutor/shared";

export function parseRetryAfterSeconds(header: string | null, nowMs = Date.now()): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    return Number.isFinite(secs) && secs >= 0 ? secs : undefined;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = Math.ceil((dateMs - nowMs) / 1000);
    return delta > 0 ? delta : 1;
  }
  return undefined;
}

export class ApiClientError extends Error {
  readonly code: ErrorCode | "network" | "unknown";
  readonly messageKey: string;
  readonly retryable: boolean;
  readonly status: number | undefined;
  readonly retryAfterSeconds: number | undefined;
  readonly isTimeout: boolean;

  constructor(
    code: ErrorCode | "network" | "unknown",
    messageKey: string,
    retryable: boolean,
    status: number | undefined,
    opts?: { retryAfterSeconds?: number | undefined; isTimeout?: boolean | undefined },
  ) {
    super(code);
    this.code = code;
    this.messageKey = messageKey;
    this.retryable = retryable;
    this.status = status;
    this.retryAfterSeconds = opts?.retryAfterSeconds;
    this.isTimeout = opts?.isTimeout === true;
  }
}

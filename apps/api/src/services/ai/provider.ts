// ---- Path: /apps/api/src/services/ai/provider.ts ----
export type ProviderName = "gemini" | "groq" | "openai" | "cloudflare" | "muxai" | "makron" | "anthropic" | "xai" | "deepseek";
export type Tier = "strong" | "fast" | "vision" | "embed" | "stt" | "tts";
export type ChainEntry = { provider: ProviderName; model: string };

export type ContentPart =
  | { kind: "text"; text: string }
  | { kind: "image"; mime: "image/png" | "image/jpeg"; data: Buffer };

export type Usage = { inputTokens: number; outputTokens: number };

export type ProviderErrorKind =
  | "rate_limited" // 429
  | "unavailable" // 500/502/503/504, network error
  | "timeout"
  | "too_large" // 413 / context or TPM exceeded
  | "unsupported" // model lacks a capability (e.g. JSON mode, vision)
  | "bad_request" // 400/401/403: our bug or bad key — NOT failed over
  | "invalid_output";

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    readonly status?: number,
    readonly retryAfterMs?: number,
    detail?: string,
  ) {
    super(detail ? `${kind}: ${detail}` : kind);
    this.name = "ProviderError";
  }
}

/** Immediate failover to the next chain entry (no sleep, no retry on the same entry — §4.1). */
export const FAILOVER_KINDS: ReadonlySet<ProviderErrorKind> = new Set([
  "rate_limited",
  "unavailable",
  "timeout",
  "too_large",
  "unsupported",
]);

export type ChatArgs = {
  model: string;
  system: string;
  parts: ContentPart[];
  maxOutputTokens: number;
  temperature: number;
  json: boolean; // request JSON-only output where the provider supports it
  signal: AbortSignal;
};

/**
 * S-13 / L-08: No tool or function-calling fields exist on ChatArgs or ChatProvider.
 */
export interface ChatProvider {
  readonly name: ProviderName;
  readonly vision: boolean;
  complete(a: ChatArgs): Promise<{ text: string; usage: Usage }>;
  stream(a: ChatArgs): AsyncIterable<string>;
}

export interface EmbedArgs {
  model: string;
  texts: string[];
  outputDimensionality: number;
  signal: AbortSignal;
}

export interface EmbedProvider {
  readonly name: ProviderName;
  embedBatch(args: EmbedArgs): Promise<number[][]>;
}

/** Strips accidental markdown code fences and `<think>...</think>` blocks before `JSON.parse`. */
export function stripCodeFences(raw: string): string {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (s.startsWith("```")) {
    s = s.replace(/^```(?:json|jsonl|ndjson)?\s*/i, "").replace(/\s*```$/i, "");
  }
  return s.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

/** Parses Retry-After header (seconds or HTTP-date) into ms, capped at 60 s (§4.1.3). */
export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.ceil(seconds * 1000), 60_000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now();
    if (delta > 0) return Math.min(delta, 60_000);
  }
  return undefined;
}

export function classifyHttpStatus(
  status: number,
  retryAfterHeader: string | null,
  detail?: string,
): ProviderError {
  const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
  if (status === 429) return new ProviderError("rate_limited", status, retryAfterMs, detail);
  if (status === 413) return new ProviderError("too_large", status, undefined, detail);
  if (status === 400 && detail && /context|token|length|too large|maximum/i.test(detail)) {
    return new ProviderError("too_large", status, undefined, detail);
  }
  if (
    status === 400 &&
    detail &&
    /thinking|unsupported|unknown field|invalid.*argument|response_format|responseMimeType|not supported/i.test(detail)
  ) {
    return new ProviderError("unsupported", status, undefined, detail);
  }
  if (status === 400 || status === 401 || status === 403) {
    return new ProviderError("bad_request", status, undefined, detail);
  }
  if (status === 404 || status === 422) {
    return new ProviderError("unsupported", status, undefined, detail);
  }
  if (status === 500 || status === 502 || status === 503 || status === 504 || status >= 500) {
    return new ProviderError("unavailable", status, retryAfterMs, detail);
  }
  return new ProviderError("unavailable", status, retryAfterMs, detail);
}

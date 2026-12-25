// ---- Path: /apps/api/src/services/ai/byok.ts ----
import type { IncomingHttpHeaders } from "node:http";
import type { z } from "zod";
import {
  BYOK_HEADERS,
  ExternalByokProviderIdSchema,
  type ExternalByokProviderId,
  type ProviderTestRequest,
  type ProviderTestResponse,
} from "@tutor/shared";
import { ROLE_BUDGETS } from "./budget";
import { ProviderError, stripCodeFences, type ChatProvider } from "./provider";
import { AnthropicProvider } from "./providers/anthropic";
import { GeminiProvider } from "./providers/gemini";
import { MakronProvider } from "./providers/makron";
import { OpenAICompatibleProvider } from "./providers/openai";
import type { AiRouter, ObjectCallArgs, ObjectCallResult, StreamCallArgs } from "./router";

export interface ByokOverride {
  provider: ExternalByokProviderId;
  model: string;
  apiKey: string;
}

const PROVIDER_BASE_URLS = {
  makron: "https://llmapi.makron.app",
  gemini: "https://generativelanguage.googleapis.com",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com",
  xai: "https://api.x.ai/v1",
  deepseek: "https://api.deepseek.com",
} as const satisfies Record<ExternalByokProviderId, string>;

const EPHEMERAL_TTL_MS = 5 * 60_000;
const EPHEMERAL_MAX_ENTRIES = 200;

type EphemeralEntry = { override: ByokOverride; expiresAt: number };
const ephemeralLessonByok = new Map<string, EphemeralEntry>();

function pruneExpired(): void {
  const now = Date.now();
  for (const [id, entry] of ephemeralLessonByok) {
    if (entry.expiresAt <= now) ephemeralLessonByok.delete(id);
  }
}

/**
 * Keeps per-lesson BYOK overrides strictly in process memory for queued -> running handoff.
 * Never persisted to Postgres, never logged, deleted immediately on lesson completion/failure.
 */
export function setEphemeralLessonByok(lessonId: string, override: ByokOverride): void {
  pruneExpired();
  if (ephemeralLessonByok.size >= EPHEMERAL_MAX_ENTRIES) {
    const oldest = ephemeralLessonByok.keys().next().value;
    if (oldest) ephemeralLessonByok.delete(oldest);
  }
  ephemeralLessonByok.set(lessonId, {
    override,
    expiresAt: Date.now() + EPHEMERAL_TTL_MS,
  });
}

export function takeEphemeralLessonByok(lessonId: string): ByokOverride | null {
  pruneExpired();
  const entry = ephemeralLessonByok.get(lessonId);
  if (!entry) return null;
  ephemeralLessonByok.delete(lessonId);
  return entry.override;
}

export function clearEphemeralLessonByok(lessonId: string): void {
  ephemeralLessonByok.delete(lessonId);
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value) && typeof value[0] === "string") return value[0].trim();
  return undefined;
}

/**
 * Parses and strictly validates optional BYOK overrides from JSON/multipart body fields
 * (`byokProvider`, `byokModel`, `byokApiKey`), avoiding custom CORS preflight headers.
 */
export function parseByokBody(rawBody: unknown): ByokOverride | null {
  if (!rawBody || typeof rawBody !== "object") return null;
  const obj = rawBody as Record<string, unknown>;
  const rawProvider = typeof obj.byokProvider === "string" ? obj.byokProvider.trim().toLowerCase() : "";
  const rawModel = typeof obj.byokModel === "string" ? obj.byokModel.trim() : "";
  const rawKey = typeof obj.byokApiKey === "string" ? obj.byokApiKey.trim() : "";
  if (!rawProvider || rawProvider === "default") return null;

  const parsedProvider = ExternalByokProviderIdSchema.safeParse(rawProvider);
  if (!parsedProvider.success) return null;
  if (parsedProvider.data === "makron") {
    return {
      provider: "makron",
      model: rawModel || "default",
      apiKey: "makron-no-key",
    };
  }
  if (!rawModel || !rawKey) return null;
  if (rawKey.length < 8 || rawKey.length > 300) return null;
  if (rawModel.length < 1 || rawModel.length > 120) return null;

  return {
    provider: parsedProvider.data,
    model: rawModel,
    apiKey: rawKey,
  };
}

/** Checks body fields first (CORS-safe), then falls back to optional `x-byok-*` headers. */
export function resolveByokOverride(rawBody: unknown, headers: IncomingHttpHeaders): ByokOverride | null {
  return parseByokBody(rawBody) ?? parseByokHeaders(headers);
}

/**
 * Parses and strictly validates optional BYOK request headers.
 * Returns null if headers are absent, invalid, or set to "default".
 */
export function parseByokHeaders(headers: IncomingHttpHeaders): ByokOverride | null {
  const rawProvider = singleHeader(headers[BYOK_HEADERS.PROVIDER]);
  const rawModel = singleHeader(headers[BYOK_HEADERS.MODEL]);
  const rawKey = singleHeader(headers[BYOK_HEADERS.KEY]);

  if (!rawProvider || rawProvider === "default") {
    return null;
  }

  const parsedProvider = ExternalByokProviderIdSchema.safeParse(rawProvider.toLowerCase());
  if (!parsedProvider.success) return null;
  if (parsedProvider.data === "makron") {
    return {
      provider: "makron",
      model: rawModel || "default",
      apiKey: "makron-no-key",
    };
  }
  if (!rawKey || !rawModel) return null;
  if (rawKey.length < 8 || rawKey.length > 300) return null;
  if (rawModel.length < 1 || rawModel.length > 120) return null;

  return {
    provider: parsedProvider.data,
    model: rawModel,
    apiKey: rawKey,
  };
}

export function createByokChatProvider(override: ByokOverride, makronBaseUrl = PROVIDER_BASE_URLS.makron): ChatProvider {
  switch (override.provider) {
    case "makron":
      return new MakronProvider(makronBaseUrl);
    case "gemini":
      return new GeminiProvider(override.apiKey, PROVIDER_BASE_URLS.gemini);
    case "openai":
      return new OpenAICompatibleProvider(override.apiKey, PROVIDER_BASE_URLS.openai, {
        name: "openai",
        vision: true,
      });
    case "xai":
      return new OpenAICompatibleProvider(override.apiKey, PROVIDER_BASE_URLS.xai, {
        name: "xai",
        vision: false,
      });
    case "deepseek":
      return new OpenAICompatibleProvider(override.apiKey, PROVIDER_BASE_URLS.deepseek, {
        name: "deepseek",
        vision: false,
      });
    case "anthropic":
      return new AnthropicProvider(override.apiKey, PROVIDER_BASE_URLS.anthropic);
  }
}

function parseJsonWithSchema<T>(
  rawText: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; summary: string } {
  const cleaned = stripCodeFences(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { ok: false, summary: "invalid_json" };
  }
  const checked = schema.safeParse(parsed);
  if (!checked.success) {
    return {
      ok: false,
      summary: checked.error.issues
        .slice(0, 6)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; "),
    };
  }
  return { ok: true, value: checked.data };
}

function createTimedAbort(parent: AbortSignal | undefined, ms: number): { signal: AbortSignal; done: () => void } {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  const onParent = () => ctl.abort();
  if (parent) {
    if (parent.aborted) ctl.abort();
    else parent.addEventListener("abort", onParent, { once: true });
  }
  return {
    signal: ctl.signal,
    done: () => {
      clearTimeout(timer);
      if (parent) parent.removeEventListener("abort", onParent);
    },
  };
}

/**
 * Wraps the base AiRouter so Pass 1, Pass 2, and Q&A route to the student's BYOK provider first.
 * Never logs the API key. Invalid keys (401/403) and quota errors (429) surface immediately.
 */
export function createByokRouter(
  base: AiRouter,
  override: ByokOverride,
  logger: { warn: (obj: object, msg?: string) => void },
  providerFactory: (o: ByokOverride) => ChatProvider = createByokChatProvider,
): AiRouter {
  const provider = providerFactory(override);
  const entryLabel = `byok:${override.provider}:${override.model}`;

  return {
    hasAvailableEntries(tier) {
      if (tier === "vision") return provider.vision || base.hasAvailableEntries(tier);
      return true;
    },

    async generateObject<T>(args: ObjectCallArgs<T>): Promise<ObjectCallResult<T>> {
      if (args.tier === "vision" && !provider.vision) {
        return base.generateObject(args);
      }

      const roleBudget = ROLE_BUDGETS[args.role];
      const started = Date.now();
      const timed = createTimedAbort(args.signal, roleBudget.timeoutMs);

      try {
        const res = await provider.complete({
          model: override.model,
          system: args.system,
          parts: args.parts,
          maxOutputTokens: roleBudget.maxOutputTokens,
          temperature: roleBudget.temperature,
          json: true,
          signal: timed.signal,
        });
        const checked = parseJsonWithSchema(res.text, args.schema);
        if (checked.ok) {
          return {
            value: checked.value,
            traces: [
              {
                role: args.role,
                entry: entryLabel,
                ok: true,
                latencyMs: Date.now() - started,
                inputTokens: res.usage.inputTokens,
                outputTokens: res.usage.outputTokens,
              },
            ],
          };
        }

        // One schema repair retry on the same BYOK provider
        const repaired = await provider.complete({
          model: override.model,
          system: args.system,
          parts: [
            ...args.parts,
            {
              kind: "text",
              text: `Your previous JSON failed validation (${checked.summary}). Output ONLY the corrected JSON object.`,
            },
          ],
          maxOutputTokens: roleBudget.maxOutputTokens,
          temperature: roleBudget.temperature,
          json: true,
          signal: timed.signal,
        });
        const checked2 = parseJsonWithSchema(repaired.text, args.schema);
        if (!checked2.ok) {
          throw new ProviderError("invalid_output", 200, undefined, checked2.summary);
        }
        return {
          value: checked2.value,
          traces: [
            {
              role: args.role,
              entry: entryLabel,
              ok: true,
              latencyMs: Date.now() - started,
              inputTokens: res.usage.inputTokens + repaired.usage.inputTokens,
              outputTokens: res.usage.outputTokens + repaired.usage.outputTokens,
            },
          ],
        };
      } catch (err) {
        const pErr =
          err instanceof ProviderError
            ? err
            : new ProviderError("unavailable", undefined, undefined, "byok_provider_error");
        logger.warn(
          { role: args.role, provider: override.provider, model: override.model, kind: pErr.kind, status: pErr.status },
          "ai.byok.object_failed",
        );
        throw pErr;
      } finally {
        timed.done();
      }
    },

    async *streamText(args: StreamCallArgs): AsyncIterable<{ chunk: string; entry: string }> {
      const roleBudget = ROLE_BUDGETS[args.role];
      const timed = createTimedAbort(args.signal, roleBudget.timeoutMs);
      try {
        for await (const chunk of provider.stream({
          model: override.model,
          system: args.system,
          parts: args.parts,
          maxOutputTokens: roleBudget.maxOutputTokens,
          temperature: roleBudget.temperature,
          json: false,
          signal: timed.signal,
        })) {
          if (chunk) yield { chunk, entry: entryLabel };
        }
      } catch (err) {
        const pErr =
          err instanceof ProviderError
            ? err
            : new ProviderError("unavailable", undefined, undefined, "byok_stream_error");
        logger.warn(
          { role: args.role, provider: override.provider, model: override.model, kind: pErr.kind, status: pErr.status },
          "ai.byok.stream_failed",
        );
        throw pErr;
      } finally {
        timed.done();
      }
    },

    embed: (texts, signal) => base.embed(texts, signal),
    embedText: (text, signal) => base.embedText(text, signal),
  };
}

/**
 * Runs a tiny 1-token HTTPS ping against the requested external provider.
 * Never logs or echoes the API key.
 */
export async function testByokProviderConnection(
  req: ProviderTestRequest,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch; timeoutMs?: number; makronBaseUrl?: string } = {},
): Promise<ProviderTestResponse> {
  const fetchFn = opts.fetchImpl ?? fetch;
  const timed = createTimedAbort(opts.signal, opts.timeoutMs ?? 12_000);

  const classifyStatus = (status: number): ProviderTestResponse => {
    if (status === 401 || status === 403) {
      return {
        ok: false,
        status: "invalid_key",
        message: "Invalid or unauthorized API key.",
        messageKey: "api.err.invalid_key",
      };
    }
    if (status === 429) {
      return {
        ok: false,
        status: "quota_exceeded",
        message: "Quota or rate limit exceeded for this API key.",
        messageKey: "api.err.quota_exceeded",
      };
    }
    return {
      ok: false,
      status: "error",
      message: `Provider returned HTTP ${status}. Check the model name and key permissions.`,
      messageKey: "api.err.error",
    };
  };

  try {
    let res: Response;
    if (req.provider === "makron") {
      const baseUrl = (opts.makronBaseUrl ?? PROVIDER_BASE_URLS.makron).replace(/\/+$/, "");
      res = await fetchFn(`${baseUrl}/api/health`, {
        method: "GET",
        signal: timed.signal,
      });
    } else if (req.provider === "gemini") {
      const url = `${PROVIDER_BASE_URLS.gemini}/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
      res = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": req.api_key ?? "",
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "ping" }] }],
          generationConfig: { maxOutputTokens: 1, temperature: 0 },
        }),
        signal: timed.signal,
      });
    } else if (req.provider === "anthropic") {
      res = await fetchFn(`${PROVIDER_BASE_URLS.anthropic}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": req.api_key ?? "",
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: req.model,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
        signal: timed.signal,
      });
    } else {
      const baseUrl = PROVIDER_BASE_URLS[req.provider];
      res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${req.api_key ?? ""}`,
        },
        body: JSON.stringify({
          model: req.model,
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
        signal: timed.signal,
      });
    }

    if (res.ok) {
      return {
        ok: true,
        status: "ready",
        message: "Connection verified.",
        messageKey: "api.status.ready",
      };
    }
    return classifyStatus(res.status);
  } catch {
    return {
      ok: false,
      status: "network_error",
      message: "Could not reach the provider over HTTPS.",
      messageKey: "api.err.network_error",
    };
  } finally {
    timed.done();
  }
}

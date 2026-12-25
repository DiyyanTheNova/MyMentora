// ---- Path: /apps/api/src/services/ai/router.ts ----
import type { z } from "zod";
import { LIMITS } from "@tutor/shared";
import type { Env } from "../../config/env";
import type { Logger } from "../../lib/logger";
import { AiBudgetGuard, ROLE_BUDGETS, type AiRole } from "./budget";
import { chainKey } from "./chain";
import { CircuitBreakerRegistry } from "./circuit-breaker";
import {
  FAILOVER_KINDS,
  ProviderError,
  stripCodeFences,
  type ChainEntry,
  type ChatProvider,
  type ContentPart,
  type EmbedProvider,
  type ProviderName,
  type Usage,
} from "./provider";
import { CloudflareProvider } from "./providers/cloudflare";
import { GeminiProvider } from "./providers/gemini";
import { MakronProvider } from "./providers/makron";
import { OpenAICompatibleProvider } from "./providers/openai";

export interface ModelAttemptTrace {
  role: AiRole;
  entry: string;
  ok: boolean;
  errorKind?: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
}

export interface ObjectCallArgs<T> {
  role: AiRole;
  tier: "strong" | "fast" | "vision";
  system: string;
  parts: ContentPart[];
  schema: z.ZodType<T>;
  signal?: AbortSignal;
}

export interface ObjectCallResult<T> {
  value: T;
  traces: ModelAttemptTrace[];
}

export interface StreamCallArgs {
  role: AiRole;
  tier: "strong" | "fast";
  system: string;
  parts: ContentPart[];
  buildContinuationParts?: () => ContentPart[] | null;
  signal?: AbortSignal;
}

export interface RouterDeps {
  env: Env;
  logger: Logger;
  providers?: Partial<Record<ProviderName, ChatProvider>>;
  embedProvider?: EmbedProvider | null;
  breaker?: CircuitBreakerRegistry;
  budget?: AiBudgetGuard;
}

function createTimedSignal(
  parent: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener("abort", onParentAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (parent) parent.removeEventListener("abort", onParentAbort);
    },
  };
}

const TRAFFIC_BACKOFF_MS = 2_000;
const MAX_RETRY_AFTER_SKIP_MS = 10_000;
const TRAFFIC_KINDS: ReadonlySet<ProviderError["kind"]> = new Set([
  "rate_limited",
  "unavailable",
  "timeout",
]);

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new ProviderError("timeout"));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(new ProviderError("timeout"));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface AiRouter {
  hasAvailableEntries(tier: "strong" | "fast" | "vision"): boolean;
  generateObject<T>(args: ObjectCallArgs<T>): Promise<ObjectCallResult<T>>;
  streamText(args: StreamCallArgs): AsyncIterable<{ chunk: string; entry: string }>;
  embed(texts: string[], signal?: AbortSignal): Promise<number[][]>;
  embedText(text: string, signal?: AbortSignal): Promise<number[]>;
}

export function createAiRouter(deps: RouterDeps): AiRouter {
  const { env, logger } = deps;
  const providers: Partial<Record<ProviderName, ChatProvider>> = { ...deps.providers };

  if (!providers.gemini && env.GEMINI_API_KEY) {
    providers.gemini = new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_BASE_URL);
  }
  const groqKey =
    env.GROQ_API_KEY ?? (env.OPENAI_API_KEY?.startsWith("gsk_") ? env.OPENAI_API_KEY : undefined);
  if (!providers.groq && groqKey) {
    providers.groq = new OpenAICompatibleProvider(groqKey, env.GROQ_BASE_URL, {
      name: "groq",
      vision: false,
    });
  }
  if (!providers.openai && env.OPENAI_API_KEY) {
    providers.openai = new OpenAICompatibleProvider(env.OPENAI_API_KEY, env.OPENAI_BASE_URL, {
      name: "openai",
      vision: true,
    });
  }
  if (!providers.muxai && env.MUXAI_BASE_URL) {
    providers.muxai = new OpenAICompatibleProvider(
      env.MUXAI_API_KEY ?? "ollama",
      env.MUXAI_BASE_URL,
      { name: "muxai", vision: false },
    );
  }
  if (!providers.makron && env.MAKRON_BASE_URL) {
    providers.makron = new MakronProvider(env.MAKRON_BASE_URL);
  }
  const cfAccountId = env.CLOUDFLARE_ACCOUNT_ID ?? env.CF_ACCOUNT_ID;
  const cfApiToken = env.CLOUDFLARE_API_TOKEN ?? env.CF_API_TOKEN;
  if (!providers.cloudflare && cfAccountId && cfApiToken) {
    providers.cloudflare = new CloudflareProvider(cfAccountId, cfApiToken);
  }

  const resolveDefaultEmbedProvider = (): EmbedProvider | null => {
    if (!env.EMBED_MODEL) return null;
    if (env.EMBED_PROVIDER === "openai" && env.OPENAI_API_KEY) {
      return new OpenAICompatibleProvider(env.OPENAI_API_KEY, env.OPENAI_BASE_URL, {
        name: "openai",
      });
    }
    if (env.GEMINI_API_KEY) {
      return new GeminiProvider(env.GEMINI_API_KEY, env.GEMINI_BASE_URL);
    }
    return null;
  };

  const embedProvider: EmbedProvider | null =
    deps.embedProvider !== undefined ? deps.embedProvider : resolveDefaultEmbedProvider();

  const breaker = deps.breaker ?? new CircuitBreakerRegistry();
  const budget =
    deps.budget ?? new AiBudgetGuard(env.GLOBAL_DAILY_AI_CALL_CAP, env.STRONG_MODEL_CONCURRENCY);

  const getChain = (tier: "strong" | "fast" | "vision"): ChainEntry[] => {
    const raw =
      tier === "strong"
        ? env.strongChain
        : tier === "fast"
          ? env.fastChain
          : env.visionChain;

    return raw.filter((entry) => {
      const p = providers[entry.provider];
      if (!p) return false;
      if (tier === "vision" && !p.vision) return false;
      return true;
    });
  };

  const runWithRoleSlot = async <T>(
    tier: "strong" | "fast" | "vision",
    fn: () => Promise<T>,
  ): Promise<T> => {
    if (tier === "strong" || tier === "vision") {
      return budget.withStrongSlot(fn);
    }
    return fn();
  };

  const parseAndValidate = <T>(
    rawText: string,
    schema: z.ZodType<T>,
  ): { ok: true; value: T } | { ok: false; errorSummary: string } => {
    const cleaned = stripCodeFences(rawText);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(cleaned);
    } catch (err) {
      return {
        ok: false,
        errorSummary: `Invalid JSON syntax: ${err instanceof Error ? err.message : "parse_error"}`,
      };
    }
    const res = schema.safeParse(parsedJson);
    if (!res.success) {
      const summary = res.error.issues
        .slice(0, 8)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; ");
      return { ok: false, errorSummary: summary };
    }
    return { ok: true, value: res.data };
  };

  const embed = async (texts: string[], signal?: AbortSignal): Promise<number[][]> => {
    if (texts.length === 0) return [];
    if (!embedProvider || !env.EMBED_MODEL) {
      throw new ProviderError("unavailable", 503, undefined, "embed_unconfigured");
    }
    budget.consumeCall();
    const timed = createTimedSignal(signal, ROLE_BUDGETS.embedding.timeoutMs);
    try {
      // D15: Single EMBED_MODEL, fixed 768 dims, ZERO failover
      return await embedProvider.embedBatch({
        model: env.EMBED_MODEL,
        texts,
        outputDimensionality: LIMITS.EMBEDDING_DIMS,
        signal: timed.signal,
      });
    } finally {
      timed.cleanup();
    }
  };

  return {
    hasAvailableEntries(tier) {
      return getChain(tier).length > 0;
    },

    /**
     * Immediate automatic failover on HTTP 429/500/502/503/504/timeout on the very first failure.
     * On Zod failure, performs one repair attempt on the same entry before failing over (§4.1.4).
     */
    async generateObject<T>(args: ObjectCallArgs<T>): Promise<ObjectCallResult<T>> {
      const chain = getChain(args.tier);
      if (chain.length === 0) {
        throw new ProviderError("unavailable", 503, undefined, `empty_chain_${args.tier}`);
      }

      const roleBudget = ROLE_BUDGETS[args.role];
      const traces: ModelAttemptTrace[] = [];
      let lastError: ProviderError = new ProviderError(
        "unavailable",
        503,
        undefined,
        "all_entries_exhausted",
      );

      const runObjectPass = async (
        entries: ChainEntry[],
        enforceBreaker: boolean,
      ): Promise<
        | { ok: true; result: ObjectCallResult<T> }
        | { ok: false; failures: Array<{ entry: ChainEntry; error: ProviderError }> }
      > => {
        const failures: Array<{ entry: ChainEntry; error: ProviderError }> = [];
        for (const entry of entries) {
          if (enforceBreaker && breaker.isOpen(entry)) continue;
          const provider = providers[entry.provider];
          if (!provider) continue;

          const key = chainKey(entry);
          const attemptOnce = async (parts: ContentPart[]): Promise<{ text: string; usage: Usage }> => {
            budget.consumeCall();
            const { signal, cleanup } = createTimedSignal(args.signal, roleBudget.timeoutMs);
            try {
              return await runWithRoleSlot(args.tier, () =>
                provider.complete({
                  model: entry.model,
                  system: args.system,
                  parts,
                  maxOutputTokens: roleBudget.maxOutputTokens,
                  temperature: roleBudget.temperature,
                  json: true,
                  signal,
                }),
              );
            } finally {
              cleanup();
            }
          };

          const startedAt = Date.now();
          try {
            const first = await attemptOnce(args.parts);
            const check1 = parseAndValidate(first.text, args.schema);
            if (check1.ok) {
              breaker.recordSuccess(entry);
              traces.push({
                role: args.role,
                entry: key,
                ok: true,
                latencyMs: Date.now() - startedAt,
                inputTokens: first.usage.inputTokens,
                outputTokens: first.usage.outputTokens,
              });
              return { ok: true, result: { value: check1.value, traces } };
            }

            logger.debug({ role: args.role, entry: key, zodError: check1.errorSummary }, "ai.object.repair");
            const repairParts: ContentPart[] = [
              ...args.parts,
              {
                kind: "text",
                text: `Your previous JSON failed schema validation:\n${check1.errorSummary}\n\nOutput ONLY the corrected valid JSON object matching the exact schema.`,
              },
            ];
            const second = await attemptOnce(repairParts);
            const check2 = parseAndValidate(second.text, args.schema);
            if (check2.ok) {
              breaker.recordSuccess(entry);
              traces.push({
                role: args.role,
                entry: key,
                ok: true,
                latencyMs: Date.now() - startedAt,
                inputTokens: first.usage.inputTokens + second.usage.inputTokens,
                outputTokens: first.usage.outputTokens + second.usage.outputTokens,
              });
              return { ok: true, result: { value: check2.value, traces } };
            }

            const invalidErr = new ProviderError("invalid_output", 200, undefined, check2.errorSummary);
            breaker.recordFailure(entry, invalidErr);
            lastError = invalidErr;
            failures.push({ entry, error: invalidErr });
            console.warn(
              `[AI TRAFFIC] role=${args.role} entry=${key} kind=${invalidErr.kind} status=${invalidErr.status ?? "none"}`,
            );
            traces.push({
              role: args.role,
              entry: key,
              ok: false,
              errorKind: invalidErr.kind,
              latencyMs: Date.now() - startedAt,
            });
          } catch (err) {
            const pErr =
              err instanceof ProviderError
                ? err
                : new ProviderError(
                    "unavailable",
                    undefined,
                    undefined,
                    err instanceof Error ? err.message : "unknown",
                  );

            console.warn(
              `[AI TRAFFIC] role=${args.role} entry=${key} kind=${pErr.kind} status=${pErr.status ?? "network"}`,
            );
            console.error(
              `[AI FAIL] provider=${entry.provider} model=${entry.model} status=${pErr.status ?? "network"} body=${pErr.message.slice(0, 300)}`,
            );
            logger.error(
              {
                role: args.role,
                entry: key,
                status: pErr.status,
                kind: pErr.kind,
                detail: pErr.message,
              },
              "ai.object.provider_failed",
            );

            traces.push({
              role: args.role,
              entry: key,
              ok: false,
              errorKind: pErr.kind,
              latencyMs: Date.now() - startedAt,
            });

            if (pErr.kind === "bad_request" && (pErr.status === 401 || pErr.status === 403)) {
              throw pErr;
            }
            breaker.recordFailure(entry, pErr);
            lastError = pErr;
            failures.push({ entry, error: pErr });
            if (pErr.kind !== "bad_request" && !FAILOVER_KINDS.has(pErr.kind) && pErr.kind !== "invalid_output") {
              throw pErr;
            }
          }
        }
        return { ok: false, failures };
      };

      const pass1 = await runObjectPass(chain, true);
      if (pass1.ok) return pass1.result;

      if (
        pass1.failures.length > 0 &&
        pass1.failures.every((f) => TRAFFIC_KINDS.has(f.error.kind))
      ) {
        const retryEntries = pass1.failures
          .filter((f) => !(f.error.retryAfterMs !== undefined && f.error.retryAfterMs > MAX_RETRY_AFTER_SKIP_MS))
          .map((f) => f.entry);
        if (retryEntries.length > 0) {
          await sleepWithSignal(TRAFFIC_BACKOFF_MS, args.signal);
          const pass2 = await runObjectPass(retryEntries, false);
          if (pass2.ok) return pass2.result;
        }
      }

      throw lastError;
    },

    /**
     * Streams JSONL across chain entries with immediate first-failure failover and
     * mid-stream continuation prompt injection (§4.1.5).
     */
    async *streamText(args: StreamCallArgs): AsyncIterable<{ chunk: string; entry: string }> {
      const chain = getChain(args.tier);
      if (chain.length === 0) {
        throw new ProviderError("unavailable", 503, undefined, `empty_chain_${args.tier}`);
      }

      const roleBudget = ROLE_BUDGETS[args.role];
      let lastError: ProviderError = new ProviderError(
        "unavailable",
        503,
        undefined,
        "all_entries_exhausted",
      );
      let attemptCount = 0;

      const runStreamPass = async function* (
        entries: ChainEntry[],
        enforceBreaker: boolean,
        failures: Array<{ entry: ChainEntry; error: ProviderError }>,
      ): AsyncGenerator<{ chunk: string; entry: string }, boolean> {
        for (const entry of entries) {
          if (enforceBreaker && breaker.isOpen(entry)) continue;
          const provider = providers[entry.provider];
          if (!provider) continue;

          const key = chainKey(entry);
          const continuationParts = attemptCount > 0 ? args.buildContinuationParts?.() ?? null : null;
          const activeParts = continuationParts ?? args.parts;
          attemptCount += 1;

          budget.consumeCall();
          const { signal, cleanup } = createTimedSignal(args.signal, roleBudget.timeoutMs);

          try {
            const iterable = provider.stream({
              model: entry.model,
              system: args.system,
              parts: activeParts,
              maxOutputTokens: roleBudget.maxOutputTokens,
              temperature: roleBudget.temperature,
              json: false,
              signal,
            });

            for await (const chunk of iterable) {
              if (chunk) {
                yield { chunk, entry: key };
              }
            }
            breaker.recordSuccess(entry);
            cleanup();
            return true;
          } catch (err) {
            cleanup();
            const pErr =
              err instanceof ProviderError
                ? err
                : new ProviderError(
                    "unavailable",
                    undefined,
                    undefined,
                    err instanceof Error ? err.message : "stream_error",
                  );

            console.warn(
              `[AI TRAFFIC] role=${args.role} entry=${key} kind=${pErr.kind} status=${pErr.status ?? "network"}`,
            );
            console.error(
              `[AI FAIL] provider=${entry.provider} model=${entry.model} status=${pErr.status ?? "network"} body=${pErr.message.slice(0, 300)}`,
            );
            logger.error(
              {
                role: args.role,
                entry: key,
                status: pErr.status,
                kind: pErr.kind,
                detail: pErr.message,
              },
              "ai.stream.provider_failed",
            );
            if (pErr.kind === "bad_request" && (pErr.status === 401 || pErr.status === 403)) {
              throw pErr;
            }
            breaker.recordFailure(entry, pErr);
            lastError = pErr;
            failures.push({ entry, error: pErr });
            logger.warn({ role: args.role, entry: key, kind: pErr.kind }, "ai.stream.failover");
          }
        }
        return false;
      };

      const pass1Failures: Array<{ entry: ChainEntry; error: ProviderError }> = [];
      const gen1 = runStreamPass(chain, true, pass1Failures);
      let step1 = await gen1.next();
      while (!step1.done) {
        yield step1.value;
        step1 = await gen1.next();
      }
      if (step1.value) return;

      if (
        pass1Failures.length > 0 &&
        pass1Failures.every((f) => TRAFFIC_KINDS.has(f.error.kind))
      ) {
        const retryEntries = pass1Failures
          .filter((f) => !(f.error.retryAfterMs !== undefined && f.error.retryAfterMs > MAX_RETRY_AFTER_SKIP_MS))
          .map((f) => f.entry);
        if (retryEntries.length > 0) {
          await sleepWithSignal(TRAFFIC_BACKOFF_MS, args.signal);
          const pass2Failures: Array<{ entry: ChainEntry; error: ProviderError }> = [];
          const gen2 = runStreamPass(retryEntries, false, pass2Failures);
          let step2 = await gen2.next();
          while (!step2.done) {
            yield step2.value;
            step2 = await gen2.next();
          }
          if (step2.value) return;
        }
      }

      throw lastError;
    },

    embed,

    async embedText(text: string, signal?: AbortSignal): Promise<number[]> {
      const vectors = await embed([text], signal);
      const first = vectors[0];
      if (!first) {
        throw new ProviderError("invalid_output", 200, undefined, "empty_embedding_vector");
      }
      return first;
    },
  };
}

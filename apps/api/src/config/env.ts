// ---- Path: /apps/api/src/config/env.ts ----
import { z } from "zod";
import { parseChain, type ChainEntry, type ProviderName } from "../services/ai/chain";

/** Thrown for invalid env. Message lists variable NAMES only — never values (S-41). */
export class EnvError extends Error {
  constructor(public readonly variables: string[]) {
    super(`Invalid environment: ${variables.join(", ")}`);
    this.name = "EnvError";
  }
}

const bool = (def: "true" | "false") =>
  z
    .enum(["true", "false", "1", "0"])
    .default(def)
    .transform((v) => v === "true" || v === "1");

const chatProvider = z.enum(["gemini", "groq", "openai", "cloudflare", "muxai", "makron"]);
const embedProvider = z.enum(["gemini", "openai"]);

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().min(1).default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  WEB_ORIGIN: z
    .string()
    .url()
    .default("http://localhost:3000")
    .transform((v) => new URL(v).origin),
  /** true → trust exactly ONE proxy hop (Render/Vercel edge). Never trusts arbitrary X-Forwarded-For chains (S-23). */
  TRUST_PROXY: bool("false"),

  // Supabase (service role is used ONLY by plugins/supabase.ts — L-03)
  SUPABASE_URL: z
    .string()
    .url()
    .transform((v) => v.replace(/\/+$/, "")),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_JWKS_URL: z.string().url().optional(),
  CLAIM_TICKET_SECRET: z.string().min(32).optional(), // deferred past Dec 26

  // Providers (all optional: the app boots without them; routes degrade)
  GROQ_API_KEY: z.string().min(1).optional(),
  GROQ_BASE_URL: z.string().url().default("https://api.groq.com/openai/v1"),
  GEMINI_API_KEY: z.string().min(1).optional(),
  GEMINI_BASE_URL: z.string().url().default("https://generativelanguage.googleapis.com/v1beta"),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_BASE_URL: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().url().default("https://api.openai.com/v1"),
    )
    .transform((v) => v.replace(/\/+$/, "")),
  MUXAI_BASE_URL: z
    .preprocess((v) => {
      if (typeof v !== "string") return undefined;
      const trimmed = v.trim().replace(/\/+$/, "");
      if (!trimmed) return undefined;
      return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
    }, z.string().url().optional()),
  MUXAI_API_KEY: z.string().min(1).optional(),
  MAKRON_BASE_URL: z
    .preprocess((v) => {
      if (typeof v !== "string") return undefined;
      const trimmed = v.trim().replace(/\/+$/, "");
      return trimmed === "" ? undefined : trimmed;
    }, z.string().url().optional()),
  CLOUDFLARE_ACCOUNT_ID: z.string().min(1).optional(),
  CLOUDFLARE_API_TOKEN: z.string().min(1).optional(),
  CLOUDFLARE_IMAGE_MODEL: z.string().min(1).optional(),
  CLOUDFLARE_IMAGE_FALLBACK_MODEL: z.string().min(1).optional(),
  CF_ACCOUNT_ID: z.string().min(1).optional(),
  CF_API_TOKEN: z.string().min(1).optional(),
  CF_IMAGE_MODEL: z.string().min(1).optional(),
  ILLUSTRATIONS_ENABLED: bool("false"),
  ENABLE_GEMINI_LIVE: bool("false"),
  LIVE_MODEL: z.string().min(1).optional(),

  // Optional ordered tier chains: "provider:model,provider:model,..." (D17)
  LLM_STRONG_CHAIN: z.string().optional(),
  LLM_FAST_CHAIN: z.string().optional(),
  LLM_VISION_CHAIN: z.string().optional(),

  // Single-entry tier variables (preserved from M1/M2; never hardcoded — D17)
  LLM_STRONG_PROVIDER: chatProvider.default("groq"),
  LLM_STRONG_MODEL: z.string().min(1).optional(),
  LLM_FAST_PROVIDER: chatProvider.default("gemini"),
  LLM_FAST_MODEL: z.string().min(1).optional(),
  EMBED_PROVIDER: embedProvider.default("gemini"),
  EMBED_MODEL: z.string().min(1).optional(),
  STT_PROVIDER: chatProvider.default("groq"),
  STT_MODEL: z.string().min(1).optional(),
  STT_FALLBACK_PROVIDER: chatProvider.optional(),
  STT_FALLBACK_MODEL: z.string().min(1).optional(),
  TTS_PROVIDER: chatProvider.default("gemini"),
  TTS_MODEL: z.string().min(1).optional(),
  TTS_FALLBACK_MODELS: z.string().default(""),
  CF_TTS_MODEL: z.string().min(1).optional(),
  CF_TTS_FALLBACK_MODEL: z.string().min(1).optional(),
  TTS_VOICE_BN: z.string().min(1).optional(),
  TTS_VOICE_EN: z.string().min(1).optional(),
  PLANNER_MAX_INPUT_CHARS: z.coerce.number().int().min(1000).max(50_000).default(10_000),
  LLM_FAILOVER_PROVIDER: chatProvider.optional(),
  LLM_STRONG_FAILOVER_MODEL: z.string().min(1).optional(),
  LLM_FAST_FAILOVER_MODEL: z.string().min(1).optional(),

  // Guards (D29, S-25)
  GLOBAL_DAILY_AI_CALL_CAP: z.coerce.number().int().min(1).default(1500),
  GLOBAL_DAILY_ILLUSTRATION_CAP: z.coerce.number().int().min(1).default(100),
  STRONG_MODEL_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
  INGEST_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
  DEMO_FIXTURE_FALLBACK: bool("true"),
  PURGE_JOB_ENABLED: bool("false"),
});

export interface SkippedChainWarning {
  tier: "strong" | "fast" | "vision";
  entry: string;
  reason: "missing_provider_key";
}

export type Env = z.infer<typeof RawEnvSchema> & {
  SUPABASE_JWKS_URL: string;
  strongChain: ChainEntry[];
  fastChain: ChainEntry[];
  visionChain: ChainEntry[];
  ttsModels: string[];
  skippedChains: SkippedChainWarning[];
};

function hasProviderKey(raw: z.infer<typeof RawEnvSchema>, provider: ProviderName): boolean {
  if (provider === "gemini") return Boolean(raw.GEMINI_API_KEY);
  if (provider === "muxai") return Boolean(raw.MUXAI_BASE_URL);
  if (provider === "makron") return Boolean(raw.MAKRON_BASE_URL);
  if (provider === "groq") {
    return Boolean(raw.GROQ_API_KEY || (raw.OPENAI_API_KEY && raw.OPENAI_API_KEY.startsWith("gsk_")));
  }
  if (provider === "cloudflare") {
    return Boolean((raw.CLOUDFLARE_ACCOUNT_ID ?? raw.CF_ACCOUNT_ID) && (raw.CLOUDFLARE_API_TOKEN ?? raw.CF_API_TOKEN));
  }
  return Boolean(raw.OPENAI_API_KEY);
}

function buildFallbackChainFromSingleVars(
  primaryProvider: ProviderName,
  primaryModel: string | undefined,
  failoverProvider: ProviderName | undefined,
  failoverModel: string | undefined,
): ChainEntry[] {
  const entries: ChainEntry[] = [];
  if (primaryModel) {
    entries.push({ provider: primaryProvider, model: primaryModel });
  }
  if (failoverProvider && failoverModel) {
    const alreadyPresent = entries.some(
      (e) => e.provider === failoverProvider && e.model === failoverModel,
    );
    if (!alreadyPresent) {
      entries.push({ provider: failoverProvider, model: failoverModel });
    }
  }
  return entries;
}

/** Empty / whitespace-only strings are treated as "not set" (so `KEY=` in .env falls back to defaults/undefined). */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (t !== "") cleaned[k] = t;
  }

  const parsed = RawEnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "(root)")))];
    throw new EnvError(names);
  }

  const raw = parsed.data;
  const skippedChains: SkippedChainWarning[] = [];
  const invalidVars: string[] = [];

  const filterAvailable = (
    tier: "strong" | "fast" | "vision",
    entries: ChainEntry[],
  ): ChainEntry[] => {
    const active: ChainEntry[] = [];
    for (const entry of entries) {
      if (!hasProviderKey(raw, entry.provider)) {
        skippedChains.push({
          tier,
          entry: `${entry.provider}:${entry.model}`,
          reason: "missing_provider_key",
        });
        continue;
      }
      active.push(entry);
    }
    return active;
  };

  const resolveTier = (
    tier: "strong" | "fast",
    varName: string,
    explicitRaw: string | undefined,
    fallbackEntries: ChainEntry[],
  ): ChainEntry[] => {
    if (explicitRaw && explicitRaw.trim() !== "") {
      try {
        return filterAvailable(tier, parseChain(explicitRaw));
      } catch {
        invalidVars.push(varName);
        return [];
      }
    }
    return filterAvailable(tier, fallbackEntries);
  };

  const strongChain = resolveTier(
    "strong",
    "LLM_STRONG_CHAIN",
    raw.LLM_STRONG_CHAIN,
    buildFallbackChainFromSingleVars(
      raw.LLM_STRONG_PROVIDER,
      raw.LLM_STRONG_MODEL,
      raw.LLM_FAILOVER_PROVIDER,
      raw.LLM_STRONG_FAILOVER_MODEL,
    ),
  );

  const fastChain = resolveTier(
    "fast",
    "LLM_FAST_CHAIN",
    raw.LLM_FAST_CHAIN,
    buildFallbackChainFromSingleVars(
      raw.LLM_FAST_PROVIDER,
      raw.LLM_FAST_MODEL,
      raw.LLM_FAILOVER_PROVIDER,
      raw.LLM_FAST_FAILOVER_MODEL,
    ),
  );

  const makronExplicitlyBlank =
    Object.prototype.hasOwnProperty.call(source, "MAKRON_BASE_URL") &&
    (typeof source.MAKRON_BASE_URL !== "string" || source.MAKRON_BASE_URL.trim() === "");
  const effectiveMakronUrl = makronExplicitlyBlank
    ? undefined
    : (raw.MAKRON_BASE_URL ?? (raw.NODE_ENV === "test" ? undefined : "https://llmapi.makron.app"));

  // Append Makron LLM Core as final backup when configured and not already explicitly listed.
  if (effectiveMakronUrl) {
    if (!strongChain.some((e) => e.provider === "makron")) {
      strongChain.push({ provider: "makron", model: "default" });
    }
    if (!fastChain.some((e) => e.provider === "makron")) {
      fastChain.push({ provider: "makron", model: "default" });
    }
  }

  const visionChain: ChainEntry[] = [];
  if (raw.LLM_VISION_CHAIN && raw.LLM_VISION_CHAIN.trim() !== "") {
    try {
      const parsedVision = parseChain(raw.LLM_VISION_CHAIN);
      if (parsedVision.some((e) => e.provider === "groq")) {
        invalidVars.push("LLM_VISION_CHAIN");
      } else {
        visionChain.push(...filterAvailable("vision", parsedVision));
      }
    } catch {
      invalidVars.push("LLM_VISION_CHAIN");
    }
  } else {
    // Derive vision-capable entries from strong/fast Gemini entries when LLM_VISION_CHAIN is unset
    const seen = new Set<string>();
    for (const entry of [...strongChain, ...fastChain]) {
      if (entry.provider === "gemini") {
        const k = `${entry.provider}:${entry.model}`;
        if (!seen.has(k)) {
          seen.add(k);
          visionChain.push(entry);
        }
      }
    }
  }

  if (raw.NODE_ENV !== "test" && !raw.DEMO_FIXTURE_FALLBACK) {
    if (strongChain.length === 0) invalidVars.push("LLM_STRONG_CHAIN");
    if (fastChain.length === 0) invalidVars.push("LLM_FAST_CHAIN");
  }

  if (invalidVars.length > 0) {
    throw new EnvError([...new Set(invalidVars)]);
  }

  const ttsModels: string[] = [];
  const seenTts = new Set<string>();
  for (const rawModel of [raw.TTS_MODEL ?? "", ...raw.TTS_FALLBACK_MODELS.split(",")]) {
    const clean = rawModel.trim();
    if (clean && !seenTts.has(clean)) {
      seenTts.add(clean);
      ttsModels.push(clean);
    }
  }

  return {
    ...raw,
    MAKRON_BASE_URL: effectiveMakronUrl,
    MUXAI_API_KEY: raw.MUXAI_API_KEY ?? (raw.MUXAI_BASE_URL ? "ollama" : undefined),
    SUPABASE_JWKS_URL: raw.SUPABASE_JWKS_URL ?? `${raw.SUPABASE_URL}/auth/v1/.well-known/jwks.json`,
    strongChain,
    fastChain,
    visionChain,
    ttsModels,
    skippedChains,
  };
}

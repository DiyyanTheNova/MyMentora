// ---- Path: /apps/api/src/services/speech/tts.ts ----
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { LIMITS, type GeminiVoicePreset, type Language } from "@tutor/shared";
import type { Env } from "../../config/env";
import { ProviderError, type ProviderErrorKind } from "../ai/provider";
import { TTS_SAMPLE_RATE, pcm16ToWav, pcmDurationMs } from "./wav";

export type TtsContentType = "audio/wav" | "audio/mpeg";

export interface TtsAudio {
  wav: Buffer;
  contentType: TtsContentType;
  durationMs: number;
}

/** §4.5: in-memory LRU (≤ 50 MB). Paired with optional Supabase Storage cache under `lesson-pdfs/tts-cache/{sha256}`. */
export class WavLruCache {
  private readonly map = new Map<string, TtsAudio>();
  private bytes = 0;

  constructor(private readonly maxBytes: number = 50 * 1024 * 1024) {}

  get(key: string): TtsAudio | null {
    const hit = this.map.get(key);
    if (!hit) return null;
    this.map.delete(key);
    this.map.set(key, hit); // refresh recency
    return hit;
  }

  set(key: string, value: TtsAudio): void {
    const prev = this.map.get(key);
    if (prev) {
      this.bytes -= prev.wav.length;
      this.map.delete(key);
    }
    if (value.wav.length > this.maxBytes) return;
    this.map.set(key, value);
    this.bytes += value.wav.length;
    for (const [k, v] of this.map) {
      if (this.bytes <= this.maxBytes) break;
      this.map.delete(k);
      this.bytes -= v.wav.length;
    }
  }

  get size(): number {
    return this.map.size;
  }

  get totalBytes(): number {
    return this.bytes;
  }
}

/** Cache key = sha256(provider|model|voice|lang|text) (§4.5). */
export function ttsCacheKey(p: { provider: string; model: string; voice: string; lang: string; text: string }): string {
  return createHash("sha256").update(`${p.provider}|${p.model}|${p.voice}|${p.lang}|${p.text}`).digest("hex");
}

export interface TtsConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  fallbackModels?: string[];
  voiceEn: string;
  voiceBn: string;
  cfAccountId?: string;
  cfApiToken?: string;
  cfModels?: string[];
  makronBaseUrl?: string;
}

export interface TtsServiceOptions {
  fetchImpl?: typeof fetch | undefined;
  cache?: WavLruCache | undefined;
  timeoutMs?: number | undefined;
  storage?: SupabaseClient | undefined;
}

const CF_AURA_SPEAKER: Record<GeminiVoicePreset, string> = {
  Kore: "asteria",
  Aoede: "luna",
  Puck: "orion",
  Charon: "arcas",
  Fenrir: "helios",
  Leda: "luna",
};

const GeminiAudioResponseSchema = z
  .object({
    candidates: z
      .array(
        z
          .object({
            content: z
              .object({
                parts: z.array(
                  z
                    .object({
                      inlineData: z.object({ mimeType: z.string().optional(), data: z.string() }).optional(),
                    })
                    .passthrough(),
                ),
              })
              .passthrough(),
          })
          .passthrough(),
      )
      .min(1),
  })
  .passthrough();

function kindForStatus(status: number): ProviderErrorKind {
  if (status === 429) return "rate_limited";
  if (status === 413) return "too_large";
  if (status === 400 || status === 401 || status === 403) return "bad_request";
  return "unavailable";
}

function shouldFailoverStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function isMp3Buffer(raw: Buffer, mimeType?: string): boolean {
  if ((mimeType ?? "").toLowerCase().includes("mpeg") || (mimeType ?? "").toLowerCase().includes("mp3")) {
    return true;
  }
  if (raw.length >= 3 && raw.subarray(0, 3).toString("ascii") === "ID3") return true;
  if (raw.length >= 2 && raw[0] === 0xff && ((raw[1] ?? 0) & 0xe0) === 0xe0) return true;
  return false;
}

function parseTtsAudio(raw: Buffer, mimeType?: string, textHint = ""): TtsAudio {
  if (raw.length >= 44 && raw.subarray(0, 4).toString("ascii") === "RIFF") {
    const byteRate = raw.readUInt32LE(28);
    const payloadBytes = Math.max(0, raw.length - 44);
    const durationMs =
      byteRate > 0 ? Math.round((payloadBytes / byteRate) * 1000) : pcmDurationMs(payloadBytes, TTS_SAMPLE_RATE);
    return { wav: raw, contentType: "audio/wav", durationMs };
  }
  if (isMp3Buffer(raw, mimeType)) {
    const estMs = Math.max(1200, Math.round((textHint.length / 15) * 1000));
    return { wav: raw, contentType: "audio/mpeg", durationMs: estMs };
  }
  const rate = Number(/rate=(\d{4,6})/.exec(mimeType ?? "")?.[1]) || TTS_SAMPLE_RATE;
  return { wav: pcm16ToWav(raw, rate), contentType: "audio/wav", durationMs: pcmDurationMs(raw.length, rate) };
}

export class TtsService {
  private readonly cache: WavLruCache;
  private readonly inflight = new Map<string, Promise<TtsAudio>>();
  private readonly geminiModels: string[];
  private readonly cfModels: string[];
  private storage: SupabaseClient | undefined;

  constructor(
    private readonly cfg: TtsConfig,
    private readonly opts: TtsServiceOptions = {},
  ) {
    this.cache = opts.cache ?? new WavLruCache();
    this.storage = opts.storage;

    const dedup = (arr: string[]) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const m of arr) {
        const clean = m.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
      return out;
    };

    this.geminiModels = cfg.apiKey ? dedup([cfg.model, ...(cfg.fallbackModels ?? [])]) : [];
    this.cfModels = cfg.cfAccountId && cfg.cfApiToken ? dedup(cfg.cfModels ?? []) : [];
  }

  attachStorage(storage: SupabaseClient): void {
    this.storage = storage;
  }

  voiceFor(lang: Language, voicePreset?: GeminiVoicePreset): string {
    if (voicePreset) return voicePreset;
    return lang === "en" ? this.cfg.voiceEn : this.cfg.voiceBn;
  }

  keyFor(text: string, lang: Language, voicePreset?: GeminiVoicePreset): string {
    const allModels = [...this.cfModels, ...this.geminiModels].join(",");
    return ttsCacheKey({
      provider: "tts-chain",
      model: allModels,
      voice: this.voiceFor(lang, voicePreset),
      lang,
      text,
    });
  }

  cached(key: string): TtsAudio | null {
    return this.cache.get(key);
  }

  async lookupPersistentCache(key: string): Promise<TtsAudio | null> {
    const mem = this.cache.get(key);
    if (mem) return mem;
    if (!this.storage?.storage) return null;
    for (const ext of ["wav", "mp3"] as const) {
      try {
        const { data, error } = await this.storage.storage
          .from("lesson-pdfs")
          .download(`tts-cache/${key}.${ext}`);
        if (error || !data) continue;
        const buf = Buffer.from(await data.arrayBuffer());
        if (buf.length < 44) continue;
        const audio = parseTtsAudio(buf, ext === "mp3" ? "audio/mpeg" : "audio/wav");
        this.cache.set(key, audio);
        return audio;
      } catch {
        /* continue */
      }
    }
    return null;
  }

  private async writePersistentCache(key: string, audio: TtsAudio): Promise<void> {
    if (!this.storage?.storage) return;
    const ext = audio.contentType === "audio/mpeg" ? "mp3" : "wav";
    try {
      await this.storage.storage.from("lesson-pdfs").upload(`tts-cache/${key}.${ext}`, audio.wav, {
        contentType: audio.contentType,
        upsert: true,
      });
    } catch {
      /* Storage mime or offline failure degrades cleanly to memory LRU */
    }
  }

  /** Concurrent identical requests share ONE upstream call. Caller has already charged the quota for a miss. */
  generate(key: string, text: string, lang: Language, voicePreset?: GeminiVoicePreset): Promise<TtsAudio> {
    const hit = this.cache.get(key);
    if (hit) return Promise.resolve(hit);
    const running = this.inflight.get(key);
    if (running) return running;

    const p = this.synthesizeChain(text.slice(0, LIMITS.TTS_TEXT_MAX), lang, voicePreset)
      .then((audio) => {
        this.cache.set(key, audio);
        void this.writePersistentCache(key, audio);
        return audio;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, p);
    return p;
  }

  private async synthesizeChain(text: string, lang: Language, voicePreset?: GeminiVoicePreset): Promise<TtsAudio> {
    type Target = { kind: "cf"; model: string } | { kind: "gemini"; model: string } | { kind: "makron"; model: string };
    const targets: Target[] = [];
    if (lang === "en") {
      for (const m of this.cfModels) targets.push({ kind: "cf", model: m });
    }
    for (const m of this.geminiModels) targets.push({ kind: "gemini", model: m });
    if (this.cfg.makronBaseUrl) targets.push({ kind: "makron", model: "makron-tts" });

    let lastError: ProviderError = new ProviderError("unavailable", 503, undefined, "tts_no_models");

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      if (!target) continue;
      const hasNext = i < targets.length - 1;
      try {
        return target.kind === "cf"
          ? await this.synthesizeCloudflare(target.model, text, voicePreset)
          : target.kind === "makron"
            ? await this.synthesizeMakron(text)
            : await this.synthesizeGemini(target.model, text, lang, voicePreset);
      } catch (err) {
        const pErr =
          err instanceof ProviderError
            ? err
            : new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.message : "tts_error");
        const status = pErr.status ?? pErr.kind;
        const canRetryNext =
          hasNext &&
          (pErr.kind === "timeout" ||
            pErr.kind === "rate_limited" ||
            pErr.kind === "unavailable" ||
            pErr.kind === "invalid_output" ||
            (pErr.status !== undefined && shouldFailoverStatus(pErr.status)));
        console.warn(`[TTS TRAFFIC] model=${target.model} status=${status} retryingNext=${canRetryNext}`);
        lastError = pErr;
        if (!canRetryNext) throw pErr;
      }
    }

    throw lastError;
  }

  private async synthesizeCloudflare(
    model: string,
    text: string,
    voicePreset?: GeminiVoicePreset,
  ): Promise<TtsAudio> {
    const doFetch = this.opts.fetchImpl ?? fetch;
    const accountId = this.cfg.cfAccountId?.trim() ?? "";
    const apiToken = this.cfg.cfApiToken ?? "";
    const speaker = voicePreset ? CF_AURA_SPEAKER[voicePreset] : "asteria";

    const timeout = AbortSignal.timeout(this.opts.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await doFetch(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text, speaker }),
          signal: timeout,
        },
      );
    } catch (err) {
      if (timeout.aborted) throw new ProviderError("timeout", undefined, undefined, "cf_tts_timeout");
      throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.name : "cf_tts_network");
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`[TTS FAIL] model=${model} status=${res.status} body=${detail.slice(0, 300)}`);
      throw new ProviderError(kindForStatus(res.status), res.status, undefined, `cf_tts_${res.status}`);
    }

    const ct = res.headers.get("content-type") ?? "";
    const raw = Buffer.from(await res.arrayBuffer());
    if (raw.length < 44) {
      throw new ProviderError("invalid_output", 200, undefined, "cf_tts_empty_audio");
    }
    return parseTtsAudio(raw, ct, text);
  }

  private async synthesizeMakron(text: string): Promise<TtsAudio> {
    const doFetch = this.opts.fetchImpl ?? fetch;
    const baseUrl = (this.cfg.makronBaseUrl ?? "").replace(/\/+$/, "");
    const timeout = AbortSignal.timeout(this.opts.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await doFetch(`${baseUrl}/api/tts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
        signal: timeout,
      });
    } catch (err) {
      if (timeout.aborted) throw new ProviderError("timeout", undefined, undefined, "makron_tts_timeout");
      throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.name : "makron_tts_network");
    }
    if (!res.ok) {
      throw new ProviderError(kindForStatus(res.status), res.status, undefined, `makron_tts_http_${res.status}`);
    }
    const raw = Buffer.from(await res.arrayBuffer());
    if (raw.length < 32) {
      throw new ProviderError("invalid_output", 200, undefined, "makron_tts_empty_audio");
    }
    return parseTtsAudio(raw, res.headers.get("content-type") ?? "audio/mpeg", text);
  }

  private async synthesizeGemini(
    model: string,
    text: string,
    lang: Language,
    voicePreset?: GeminiVoicePreset,
  ): Promise<TtsAudio> {
    const doFetch = this.opts.fetchImpl ?? fetch;
    const voice = this.voiceFor(lang, voicePreset);
    const body = {
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        ...(voice ? { speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } : {}),
      },
    };

    const timeout = AbortSignal.timeout(this.opts.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await doFetch(
        `${this.cfg.baseUrl.replace(/\/$/, "")}/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": this.cfg.apiKey },
          body: JSON.stringify(body),
          signal: timeout,
        },
      );
    } catch (err) {
      if (timeout.aborted) throw new ProviderError("timeout", undefined, undefined, "tts_timeout");
      throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.name : "tts_network");
    }

    if (!res.ok) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const detail = await res.text().catch(() => "");
      console.error(`[TTS FAIL] model=${model} status=${res.status} body=${detail.slice(0, 300)}`);
      throw new ProviderError(
        kindForStatus(res.status),
        res.status,
        Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 60_000) : undefined,
        `tts_http_${res.status}${detail ? `:${detail.slice(0, 300)}` : ""}`,
      );
    }

    const parsed = GeminiAudioResponseSchema.safeParse(await res.json().catch(() => null));
    const inline = parsed.success
      ? parsed.data.candidates[0]?.content.parts.find((p) => p.inlineData)?.inlineData
      : undefined;
    if (!inline) throw new ProviderError("invalid_output", 200, undefined, "tts_no_audio");

    const raw = Buffer.from(inline.data, "base64");
    if (raw.length < 2) throw new ProviderError("invalid_output", 200, undefined, "tts_empty_audio");

    return parseTtsAudio(raw, inline.mimeType, text);
  }
}

/** null → server TTS is simply "not configured"; /v1/tts answers 503 and the client falls to the next tier. */
export function createTtsService(env: Env, opts: TtsServiceOptions = {}): TtsService | null {
  const geminiModels = env.ttsModels?.length ? env.ttsModels : env.TTS_MODEL ? [env.TTS_MODEL] : [];
  const cfAccountId = env.CLOUDFLARE_ACCOUNT_ID ?? env.CF_ACCOUNT_ID;
  const cfApiToken = env.CLOUDFLARE_API_TOKEN ?? env.CF_API_TOKEN;
  const cfModels = [env.CF_TTS_MODEL ?? "", env.CF_TTS_FALLBACK_MODEL ?? ""].filter((m) => m.trim().length > 0);
  const hasGemini = Boolean(env.GEMINI_API_KEY && geminiModels.length > 0);
  const hasCf = Boolean(cfAccountId && cfApiToken && cfModels.length > 0);
  const hasMakron = Boolean(env.MAKRON_BASE_URL);
  if (!hasGemini && !hasCf && !hasMakron) return null;

  return new TtsService(
    {
      apiKey: env.GEMINI_API_KEY ?? "",
      baseUrl: env.GEMINI_BASE_URL,
      model: geminiModels[0] ?? "",
      fallbackModels: geminiModels.slice(1),
      voiceEn: env.TTS_VOICE_EN ?? "",
      voiceBn: env.TTS_VOICE_BN ?? "",
      ...(cfAccountId ? { cfAccountId } : {}),
      ...(cfApiToken ? { cfApiToken } : {}),
      cfModels,
      ...(env.MAKRON_BASE_URL ? { makronBaseUrl: env.MAKRON_BASE_URL } : {}),
    },
    opts,
  );
}

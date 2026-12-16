// ---- Path: /apps/api/src/services/speech/stt.ts ----
import { z } from "zod";
import { LIMITS, type Language } from "@tutor/shared";
import { ProviderError, type ProviderErrorKind } from "../ai/provider";

export interface SttConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export type AudioContainer = "webm" | "ogg" | "wav" | "mp4";

/** S-27: MIME allow-list (parameters such as ;codecs=opus are stripped before comparing). */
export const ALLOWED_AUDIO_MIME: ReadonlySet<string> = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
]);

export function normalizeMime(raw: string): string {
  return (raw.split(";")[0] ?? "").trim().toLowerCase();
}

/** Never trust the declared MIME alone: check the container's magic bytes. */
export function sniffAudioContainer(b: Buffer): AudioContainer | null {
  if (b.length < 12) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (b.toString("ascii", 0, 4) === "OggS") return "ogg";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WAVE") return "wav";
  if (b.toString("ascii", 4, 8) === "ftyp") return "mp4";
  return null;
}

const CONTAINER_MIME: Record<AudioContainer, string> = {
  webm: "audio/webm",
  ogg: "audio/ogg",
  wav: "audio/wav",
  mp4: "audio/mp4",
};

/** confidence = clamp(exp(mean(avg_logprob)), 0, 1); no segments → neutral 0.5. */
export function confidenceFromSegments(segments: ReadonlyArray<{ avg_logprob: number }> | undefined): number {
  if (!segments || segments.length === 0) return 0.5;
  const mean = segments.reduce((s, x) => s + x.avg_logprob, 0) / segments.length;
  const c = Math.exp(mean);
  return Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5;
}

const WhisperResponseSchema = z
  .object({
    text: z.string(),
    segments: z.array(z.object({ avg_logprob: z.number() }).passthrough()).optional(),
  })
  .passthrough();

function kindForStatus(status: number): ProviderErrorKind {
  if (status === 429) return "rate_limited";
  if (status === 413) return "too_large";
  if (status === 400 || status === 401 || status === 403) return "bad_request";
  return "unavailable";
}

export interface CloudflareSttConfig {
  accountId: string;
  apiToken: string;
  model: string;
}

export interface TranscribeArgs {
  config: SttConfig | null;
  cloudflareFallback?: CloudflareSttConfig | null;
  audio: Buffer;
  container: AudioContainer;
  language: Language;
  fetchImpl?: typeof fetch | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

async function transcribeViaGroq(
  config: SttConfig,
  a: TranscribeArgs,
  doFetch: typeof fetch,
  signal: AbortSignal,
  timeout: AbortSignal,
): Promise<{ transcript: string; confidence: number }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(a.audio)], { type: CONTAINER_MIME[a.container] }), `audio.${a.container}`);
  form.append("model", config.model);
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  form.append("language", a.language === "en" ? "en" : "bn");
  if (a.language === "bn") {
    form.append("prompt", "বাংলায় গণিত, বিজ্ঞান ও শিক্ষামূলক প্রশ্ন। সঠিক বাংলা বানান ব্যবহার করুন।");
  } else if (a.language === "banglish") {
    form.append("prompt", "Bangla speech mixed with English maths and science terms.");
  } else {
    form.append("prompt", "Clear English STEM tutoring question with math and science terms.");
  }

  let res: Response;
  try {
    res = await doFetch(`${config.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}` },
      body: form,
      signal,
    });
  } catch (err) {
    if (timeout.aborted) throw new ProviderError("timeout", undefined, undefined, "stt_timeout");
    throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.name : "stt_network");
  }

  if (!res.ok) {
    const retryAfter = Number(res.headers.get("retry-after"));
    throw new ProviderError(
      kindForStatus(res.status),
      res.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 60_000) : undefined,
      "stt_http_error",
    );
  }

  const parsed = WhisperResponseSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new ProviderError("invalid_output", 200, undefined, "stt_bad_response");

  return {
    transcript: parsed.data.text.trim().slice(0, LIMITS.QA_TEXT_MAX),
    confidence: confidenceFromSegments(parsed.data.segments),
  };
}

const CfWhisperResponseSchema = z
  .object({
    result: z.object({ text: z.string() }).passthrough().optional(),
    text: z.string().optional(),
  })
  .passthrough();

async function transcribeViaCloudflare(
  cf: CloudflareSttConfig,
  a: TranscribeArgs,
  doFetch: typeof fetch,
  signal: AbortSignal,
  timeout: AbortSignal,
): Promise<{ transcript: string; confidence: number }> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cf.accountId.trim())}/ai/run/${cf.model}`;
  let res: Response;
  try {
    res = await doFetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cf.apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        audio: a.audio.toString("base64"),
        language: a.language === "en" ? "en" : "bn",
      }),
      signal,
    });
  } catch (err) {
    if (timeout.aborted) throw new ProviderError("timeout", undefined, undefined, "cf_stt_timeout");
    throw new ProviderError("unavailable", undefined, undefined, err instanceof Error ? err.name : "cf_stt_network");
  }

  if (!res.ok) {
    throw new ProviderError(kindForStatus(res.status), res.status, undefined, `cf_stt_http_${res.status}`);
  }

  const parsed = CfWhisperResponseSchema.safeParse(await res.json().catch(() => null));
  const rawText = parsed.success ? (parsed.data.result?.text ?? parsed.data.text ?? "") : "";
  const transcript = rawText.trim().slice(0, LIMITS.QA_TEXT_MAX);
  if (!transcript) throw new ProviderError("invalid_output", 200, undefined, "cf_stt_empty");
  return { transcript, confidence: 0.7 };
}

/**
 * R9: Groq whisper primary with Cloudflare Workers AI Whisper failover.
 * The audio buffer is zero-filled in `finally` (S-27: audio is never stored, logged, or kept in memory).
 */
export async function transcribeAudio(a: TranscribeArgs): Promise<{ transcript: string; confidence: number }> {
  const doFetch = a.fetchImpl ?? fetch;
  const timeout = AbortSignal.timeout(a.timeoutMs ?? 15_000);
  const signal = a.signal ? AbortSignal.any([a.signal, timeout]) : timeout;

  try {
    if (a.config) {
      try {
        return await transcribeViaGroq(a.config, a, doFetch, signal, timeout);
      } catch (err) {
        if (!a.cloudflareFallback) throw err;
        console.warn(
          `[STT TRAFFIC] groq failed (${err instanceof Error ? err.message : "err"}), failing over to cloudflare:${a.cloudflareFallback.model}`,
        );
      }
    }
    if (a.cloudflareFallback) {
      return await transcribeViaCloudflare(a.cloudflareFallback, a, doFetch, signal, timeout);
    }
    throw new ProviderError("unavailable", 503, undefined, "stt_unconfigured");
  } finally {
    a.audio.fill(0);
  }
}

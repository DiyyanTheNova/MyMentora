// ---- Path: /apps/api/src/routes/stt.ts ----
import type { FastifyPluginAsync } from "fastify";
import { LIMITS, SttMetaSchema, SttResponseSchema, UuidSchema } from "@tutor/shared";
import type { Env } from "../config/env";
import { providerErrorCode, sendError } from "../lib/respond-error";
import { chargeUsage } from "../lib/usage";
import { loadOwnedLesson, resolveClients } from "../services/lessons/access";
import {
  ALLOWED_AUDIO_MIME,
  normalizeMime,
  sniffAudioContainer,
  transcribeAudio,
  type SttConfig,
} from "../services/speech/stt";

export interface SttRoutesOptions {
  env: Env;
  fetchImpl?: typeof fetch | undefined;
}

/** POST /v1/stt — multipart `meta` (JSON) + `audio`. Audio is never stored or logged (S-27). */
export const sttRoutes: FastifyPluginAsync<SttRoutesOptions> = async (app, opts) => {
  const { env } = opts;
  const cfAccountId = env.CLOUDFLARE_ACCOUNT_ID ?? env.CF_ACCOUNT_ID;
  const cfApiToken = env.CLOUDFLARE_API_TOKEN ?? env.CF_API_TOKEN;
  const cfFallbackModel =
    env.STT_FALLBACK_PROVIDER === "cloudflare" && env.STT_FALLBACK_MODEL
      ? env.STT_FALLBACK_MODEL
      : cfAccountId && cfApiToken
        ? "@cf/openai/whisper-large-v3-turbo"
        : null;
  const cloudflareFallback =
    cfAccountId && cfApiToken && cfFallbackModel
      ? { accountId: cfAccountId, apiToken: cfApiToken, model: cfFallbackModel }
      : null;

  const config: SttConfig | null =
    env.GROQ_API_KEY && env.STT_MODEL
      ? { apiKey: env.GROQ_API_KEY, baseUrl: env.GROQ_BASE_URL, model: env.STT_MODEL }
      : null;

  app.post(
    "/v1/stt",
    {
      bodyLimit: Math.ceil(5.5 * 1024 * 1024),
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) return sendError(reply, request, "unauthorized");
      if (!request.isMultipart()) return sendError(reply, request, "validation_failed");

      let metaRaw: unknown;
      let audio: Buffer | null = null;
      let mime = "";
      let tooLarge = false;

      // Drain every part even on failure, so the connection is never left half-read.
      for await (const part of request.parts({
        limits: { fileSize: LIMITS.STT_AUDIO_MAX_BYTES, files: 1, fields: 2, parts: 3 },
      })) {
        if (part.type === "file") {
          if (part.fieldname === "audio" && audio === null) {
            mime = normalizeMime(part.mimetype);
            try {
              audio = await part.toBuffer();
            } catch {
              tooLarge = true;
            }
          } else {
            part.file.resume();
          }
        } else if (part.fieldname === "meta" && typeof part.value === "string") {
          try {
            metaRaw = JSON.parse(part.value);
          } catch {
            metaRaw = undefined;
          }
        }
      }

      if (tooLarge) return sendError(reply, request, "audio_invalid", 413);
      const meta = SttMetaSchema.safeParse(metaRaw);
      if (!meta.success || audio === null) return sendError(reply, request, "validation_failed");
      if (!ALLOWED_AUDIO_MIME.has(mime)) {
        audio.fill(0);
        return sendError(reply, request, "audio_invalid");
      }
      const container = sniffAudioContainer(audio);
      if (!container || audio.length === 0) {
        audio.fill(0);
        return sendError(reply, request, "audio_invalid");
      }

      // S-21: ownership via the user client (RLS) → 404, never 403. Skip for /new dictation and Sample Lessons.
      const { admin, user } = resolveClients(app);
      if (meta.data.lesson_id && UuidSchema.safeParse(meta.data.lesson_id).success) {
        const lesson = await loadOwnedLesson(user(owner.jwt), meta.data.lesson_id);
        if (!lesson) {
          audio.fill(0);
          return sendError(reply, request, "not_found");
        }
      }

      if (!config && !cloudflareFallback) {
        audio.fill(0);
        return sendError(reply, request, "ai_unavailable");
      }

      // S-24: quota (stt_seconds) before the upstream call; fails closed.
      const charge = await chargeUsage(admin, owner, "stt_seconds", meta.data.duration_ms / 1000, request.log);
      if (charge === "exceeded") {
        audio.fill(0);
        return sendError(reply, request, "quota_exceeded");
      }
      if (charge === "unavailable") {
        audio.fill(0);
        return sendError(reply, request, "capacity");
      }

      try {
        const out = await transcribeAudio({
          config,
          cloudflareFallback,
          audio, // zero-filled inside transcribeAudio's finally
          container,
          language: meta.data.language,
          fetchImpl: opts.fetchImpl,
          signal: AbortSignal.timeout(20_000),
        });
        return reply.send(
          SttResponseSchema.parse({
            transcript: out.transcript,
            confidence: out.confidence,
            duration_ms: meta.data.duration_ms,
          }),
        );
      } catch (err) {
        request.log.warn({ code: providerErrorCode(err) }, "stt.failed");
        return sendError(reply, request, providerErrorCode(err));
      }
    },
  );
};

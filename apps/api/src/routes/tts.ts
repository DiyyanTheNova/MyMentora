// ---- Path: /apps/api/src/routes/tts.ts ----
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { resolveDemoSlug, resolveSampleMode, TtsRequestSchema, UuidSchema } from "@tutor/shared";
import type { Env } from "../config/env";
import { providerErrorCode, sendError } from "../lib/respond-error";
import { chargeUsage } from "../lib/usage";
import { loadOwnedLesson, parseLooseProtocol, resolveClients, type LessonRow } from "../services/lessons/access";
import { getSampleQaSteps } from "../services/lessons/qa-store";
import { resolveFixtureTtsText, resolveTtsText } from "../services/lessons/resolve-tts-text";
import { ProviderError } from "../services/ai/provider";
import type { TtsService } from "../services/speech/tts";

export interface TtsRoutesOptions {
  tts: TtsService | null;
  env?: Env;
}

/**
 * POST /v1/tts → audio/wav (PCM16, 24 kHz, mono). D19: the body is a REFERENCE only; the text is
 * resolved on the server from user-owned DB rows or server-owned Sample Lesson fixtures.
 * Only cache MISSES count against tts_chars.
 */
export const ttsRoutes: FastifyPluginAsync<TtsRoutesOptions> = async (app, { tts, env }) => {
  const allowDevQuotaFallback = env?.NODE_ENV === "development" && env.DEMO_FIXTURE_FALLBACK;

  app.get("/v1/tts/status", async (_request, reply) => {
    const cfReady = Boolean(
      (env?.CLOUDFLARE_ACCOUNT_ID ?? env?.CF_ACCOUNT_ID) &&
        (env?.CLOUDFLARE_API_TOKEN ?? env?.CF_API_TOKEN) &&
        (env?.CF_TTS_MODEL ?? env?.CF_TTS_FALLBACK_MODEL),
    );
    const studioAvailable = Boolean(tts !== null || cfReady || (env?.GEMINI_API_KEY && env.TTS_MODEL));
    return reply.status(200).send({
      studioAvailable,
      model: studioAvailable ? (env?.TTS_MODEL ?? env?.CF_TTS_MODEL ?? null) : null,
      voiceEn: env?.TTS_VOICE_EN ?? null,
      voiceBn: env?.TTS_VOICE_BN ?? null,
    });
  });

  app.withTypeProvider<ZodTypeProvider>().post(
    "/v1/tts",
    {
      bodyLimit: 64 * 1024,
      schema: { body: TtsRequestSchema },
      config: { rateLimit: { max: 60, timeWindow: "1 minute" } },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) return sendError(reply, request, "unauthorized");
      const body = request.body;
      const { admin, user: makeUser } = resolveClients(app);
      const user = makeUser(owner.jwt);

      let lesson: LessonRow | null = null;
      if (UuidSchema.safeParse(body.lesson_id).success) {
        lesson = await loadOwnedLesson(user, body.lesson_id);
        if (!lesson && app.lessonStore) {
          const fallbackRow = await app.lessonStore.getLessonForOwner(body.lesson_id, owner.id, owner.jwt);
          if (fallbackRow) {
            lesson = {
              id: fallbackRow.id,
              mode: fallbackRow.mode,
              language: fallbackRow.language,
              sourceKind: fallbackRow.source_kind,
              sourceLessonId: fallbackRow.source_lesson_id,
              protocol: parseLooseProtocol(fallbackRow.protocol),
            };
          }
        }
      }

      let text: string | null = null;
      if (lesson) {
        text = await resolveTtsText(user, lesson, body);
      } else {
        const sampleMode = resolveSampleMode(body.lesson_id);
        if (!sampleMode) return sendError(reply, request, "not_found");
        const demoSlug = resolveDemoSlug(body.lesson_id);
        const qaSteps =
          body.ref.kind === "qa" ? getSampleQaSteps(owner.id, body.ref.request_id) : undefined;
        text = resolveFixtureTtsText(sampleMode, body, qaSteps, demoSlug);
      }
      if (!text) return sendError(reply, request, "not_found");

      if (!tts) {
        console.error(
          `[TTS FAIL] model=${env?.TTS_MODEL ?? "unset"} status=503 body=tts_not_configured`,
        );
        return sendError(reply, request, "ai_unavailable"); // client falls to the next tier
      }

      const key = tts.keyFor(text, body.language, body.voice_preset);
      tts.attachStorage(admin);
      let audio = await tts.lookupPersistentCache(key);

      if (!audio) {
        const charge = await chargeUsage(admin, owner, "tts_chars", text.length, request.log);
        if (charge === "exceeded") return sendError(reply, request, "quota_exceeded");
        if (charge === "unavailable" && !allowDevQuotaFallback) {
          return sendError(reply, request, "capacity");
        }
        try {
          audio = await tts.generate(key, text, body.language, body.voice_preset);
        } catch (err) {
          const status = err instanceof ProviderError ? (err.status ?? err.kind) : "error";
          const detail = err instanceof Error ? err.message.slice(0, 300) : "tts_failed";
          console.error(`[TTS FAIL] model=${env?.TTS_MODEL ?? "unset"} status=${status} body=${detail}`);
          request.log.warn(
            {
              code: providerErrorCode(err),
              status: err instanceof ProviderError ? err.status : undefined,
              reason: err instanceof ProviderError ? err.message : undefined,
            },
            "tts.failed",
          );
          return sendError(reply, request, providerErrorCode(err));
        }
      }

      return reply
        .header("content-type", audio.contentType)
        .header("x-audio-duration-ms", String(audio.durationMs))
        .header("access-control-expose-headers", "X-Audio-Duration-Ms")
        .send(audio.wav);
    },
  );
};

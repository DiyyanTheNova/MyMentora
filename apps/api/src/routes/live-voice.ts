// ---- Path: /apps/api/src/routes/live-voice.ts ----
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { sendError } from "../lib/respond-error";

const LiveVoiceSessionBodySchema = z.object({
  lesson_id: z.string().uuid().optional(),
  language: z.enum(["bn", "en", "banglish"]).default("en"),
  translate_to: z.enum(["en", "bn"]).optional(),
});

/**
 * Optional real-time voice Q&A endpoint skeleton (model ID read from LIVE_MODEL env var).
 * Gated behind ENABLE_GEMINI_LIVE=false by default; never exposes GEMINI_API_KEY to the browser.
 */
export function liveVoiceRoutes(opts: {
  enabled: boolean;
  hasGeminiKey: boolean;
  model?: string | undefined;
  illustrationsEnabled?: boolean | undefined;
  ttsEnabled?: boolean | undefined;
}): FastifyPluginAsync {
  return async (app) => {
    app.get("/v1/live-voice/status", async (_request, reply) => {
      const liveVoiceEnabled = Boolean(opts.enabled && opts.hasGeminiKey && opts.model);
      return reply.status(200).send({
        liveVoiceEnabled,
        illustrationsEnabled: Boolean(opts.illustrationsEnabled),
        ttsEnabled: Boolean(opts.ttsEnabled),
        studioAvailable: Boolean(opts.ttsEnabled),
        liveModel: opts.enabled ? (opts.model ?? null) : null,
      });
    });

    app.post(
      "/v1/live-voice/session",
      {
        config: { rateLimit: { max: 15, timeWindow: "1 minute" } },
      },
      async (request, reply) => {
        if (!request.owner) return sendError(reply, request, "unauthorized");
        if (!opts.enabled) return sendError(reply, request, "forbidden");
        if (!opts.hasGeminiKey || !opts.model) return sendError(reply, request, "ai_unavailable");

        const parsed = LiveVoiceSessionBodySchema.safeParse(request.body ?? {});
        if (!parsed.success) return sendError(reply, request, "validation_failed");

        return reply.status(200).send({
          session_id: request.id,
          model: opts.model,
          language: parsed.data.language,
          ...(parsed.data.translate_to ? { translate_to: parsed.data.translate_to } : {}),
          transport: "server_proxy_required",
        });
      },
    );
  };
}

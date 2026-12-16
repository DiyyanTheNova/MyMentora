// ---- Path: /apps/api/src/routes/demo.ts ----
import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  ApiErrorSchema,
  CreateLessonResponseSchema,
  LanguageSchema,
  ModeSchema,
} from "@tutor/shared";
import type { Env } from "../config/env";
import { getGoldenLessonProtocol } from "../fixtures";
import { AppError } from "../lib/errors";
import { replayGoldenFixture } from "../services/lessons/fixture-replay";

const DemoParamsSchema = z.object({
  slug: ModeSchema,
});

const DemoQuerySchema = z.object({
  language: LanguageSchema.default("en"),
});

/**
 * POST /v1/demo/:slug (§2.7 & §2.9)
 * Creates a ready golden fixture lesson with zero AI calls and zero AI quota cost (D20).
 */
export const demoRoutes: FastifyPluginAsync<{ env: Env }> = async (app, { env }) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.post(
    "/v1/demo/:slug",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        params: DemoParamsSchema,
        querystring: DemoQuerySchema,
        response: {
          201: CreateLessonResponseSchema,
          400: ApiErrorSchema,
          401: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      if (!owner) throw new AppError("unauthorized");

      const lessonId = randomUUID();
      const mode = request.params.slug;
      const language = request.query.language;

      try {
        await app.lessonStore.createLesson({
          id: lessonId,
          owner_id: owner.id,
          mode,
          language,
          status: "queued",
          source_kind: "prompt",
          illustrations: false,
          model_trace: { fixture: true },
        });

        await replayGoldenFixture({
          lessonId,
          ownerId: owner.id,
          mode,
          language,
          store: app.lessonStore,
        });
      } catch (err) {
        if (env.NODE_ENV === "development" && env.DEMO_FIXTURE_FALLBACK) {
          request.log.error(
            { err: err instanceof Error ? err.message : err, ownerId: owner.id, mode },
            "demo.db_write_failed_dev_fallback",
          );
          const protocol = getGoldenLessonProtocol({ lessonId, mode, language });
          app.lessonStore.saveDevFixtureLesson({
            id: lessonId,
            owner_id: owner.id,
            mode,
            language,
            user_prompt: protocol.title,
            protocol,
          });
        } else {
          throw err;
        }
      }

      return reply.code(201).send({
        lesson_id: lessonId,
        status: "ready" as const,
        stream_path: `/v1/lessons/${lessonId}/stream`,
        source: { kind: "prompt" as const },
      });
    },
  );
};

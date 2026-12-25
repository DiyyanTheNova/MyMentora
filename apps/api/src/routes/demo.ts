// ---- Path: /apps/api/src/routes/demo.ts ----
import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  ApiErrorSchema,
  DemoLessonResponseSchema,
  DemoSlugSchema,
  LanguageSchema,
  ModeSchema,
  resolveDemoSlug,
} from "@tutor/shared";
import type { Env } from "../config/env";
import { getDemoLessonBundle, getGoldenLessonProtocol } from "../fixtures";
import { replayGoldenFixture } from "../services/lessons/fixture-replay";

const DemoParamsSchema = z.object({
  slug: z.union([ModeSchema, DemoSlugSchema]),
});

const DemoQuerySchema = z.object({
  language: LanguageSchema.default("en"),
});

/**
 * POST /v1/demo/:slug (§2.7 & §2.9)
 * Creates a ready golden or 15-demo fixture lesson with zero AI calls and zero AI quota cost (D20).
 * When called without a Supabase session, returns a stateless fixture reference (zero DB writes)
 * so guests can still launch all 15 demos immediately.
 */
export const demoRoutes: FastifyPluginAsync<{ env: Env }> = async (app, { env }) => {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.post(
    "/v1/demo/:slug",
    {
      config: { rateLimit: { max: 20, timeWindow: "1 minute" } },
      schema: {
        params: DemoParamsSchema,
        querystring: DemoQuerySchema,
        response: {
          201: DemoLessonResponseSchema,
          400: ApiErrorSchema,
          401: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const owner = request.owner;
      const rawSlug = request.params.slug;
      const demoSlug = resolveDemoSlug(rawSlug);

      // Stateless public demo response when no guest session is available.
      if (!owner) {
        const publicId = demoSlug ?? rawSlug;
        return reply.code(201).send({
          lesson_id: publicId,
          status: "ready" as const,
          stream_path: `/v1/lessons/${publicId}/stream`,
          source: { kind: "prompt" as const },
        });
      }

      const lessonId = randomUUID();
      const demoBundle = demoSlug ? getDemoLessonBundle({ slug: demoSlug, lessonId }) : null;
      const mode = demoBundle ? demoBundle.protocol.mode : (rawSlug as z.infer<typeof ModeSchema>);
      const language = demoBundle ? demoBundle.protocol.language : request.query.language;

      try {
        await app.lessonStore.createLesson({
          id: lessonId,
          owner_id: owner.id,
          mode,
          language,
          title: demoBundle ? demoBundle.protocol.title : "",
          status: demoBundle ? "ready" : "queued",
          source_kind: "prompt",
          illustrations: Boolean(demoBundle),
          protocol: demoBundle ? demoBundle.protocol : null,
          model_trace: { fixture: true, ...(demoSlug ? { demo_slug: demoSlug } : {}) },
        });

        if (demoBundle) {
          await app.lessonStore.saveTeacherNotes({
            lessonId,
            ownerId: owner.id,
            notes: demoBundle.notes,
            fingerprint: `demo:${demoSlug}`,
          });
        } else {
          await replayGoldenFixture({
            lessonId,
            ownerId: owner.id,
            mode,
            language,
            store: app.lessonStore,
          });
        }
      } catch (err) {
        if (env.NODE_ENV === "development" && env.DEMO_FIXTURE_FALLBACK) {
          request.log.error(
            { err: err instanceof Error ? err.message : err, ownerId: owner.id, slug: rawSlug },
            "demo.db_write_failed_dev_fallback",
          );
          const protocol = demoBundle
            ? demoBundle.protocol
            : getGoldenLessonProtocol({ lessonId, mode, language });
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

// ---- Path: /apps/api/src/app.ts ----
import { randomUUID } from "node:crypto";
import multipart from "@fastify/multipart";
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler } from "fastify-type-provider-zod";
import type { JWTVerifyGetKey } from "jose";
import type { Env } from "./config/env";
import { createLogger, type Logger } from "./lib/logger";
import { authPlugin } from "./plugins/auth";
import { errorsPlugin } from "./plugins/errors";
import { quotaPlugin } from "./plugins/quota";
import { rateLimitPlugin } from "./plugins/rate-limit";
import { fastifyServerOptions, securityPlugin } from "./plugins/security";
import { ssePlugin } from "./plugins/sse";
import { supabasePlugin, type SupabaseFactory } from "./plugins/supabase";
import { demoRoutes } from "./routes/demo";
import { healthRoutes } from "./routes/health";
import { lessonsRoutes } from "./routes/lessons";
import { lessonPagesRoutes } from "./routes/lessons.pages";
import { liveVoiceRoutes } from "./routes/live-voice";
import { providersRoutes } from "./routes/providers";
import { qaRoutes } from "./routes/qa";
import { sttRoutes } from "./routes/stt";
import { ttsRoutes } from "./routes/tts";
import { createAiRouter, type AiRouter } from "./services/ai/router";
import {
  createLessonRunner,
  type LessonIngestor,
  type LessonRunner,
} from "./services/lessons/lesson-runner";
import { LessonStore } from "./services/lessons/lesson-store";
import { LessonStreamHub } from "./services/lessons/stream-hub";
import { createTtsService, type TtsService } from "./services/speech/tts";

export interface AppDeps {
  env: Env;
  logger?: Logger;
  /** Test seam: replaces the remote JWKS. */
  keyResolver?: JWTVerifyGetKey;
  /** Test seam: replaces real Supabase clients. */
  supabase?: SupabaseFactory;
  /** Test seam: replaces the AI router (used by offline smoke & route tests). */
  aiRouter?: AiRouter;
  /** Test seam: replaces PDF ingestion pipeline in lesson-runner. */
  ingestor?: LessonIngestor;
  /** Test seam: replaces the server-TTS service (null = "not configured"). */
  ttsService?: TtsService | null;
  /** Test seam: replaces `fetch` for the Groq STT call. */
  sttFetch?: typeof fetch;
  /** Test seam: replaces `fetch` for POST /v1/providers/test pings. */
  providerTestFetch?: typeof fetch;
}

declare module "fastify" {
  interface FastifyInstance {
    aiRouter: AiRouter;
    lessonStore: LessonStore;
    lessonHub: LessonStreamHub;
    lessonRunner: LessonRunner;
  }
}

/**
 * Plugin order is deliberate (hooks run in registration order):
 * errors → security → auth → rate-limit → supabase → quota → multipart → sse → routes
 */
export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { env } = deps;
  const baseLogger = deps.logger ?? createLogger(env);
  const logger: FastifyBaseLogger = baseLogger;

  for (const skipped of env.skippedChains) {
    baseLogger.warn(skipped, "ai.chain.skipped");
  }

  const app = Fastify({
    loggerInstance: logger,
    ...fastifyServerOptions(env),
    genReqId: () => randomUUID(),
    disableRequestLogging: env.NODE_ENV === "test",
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(errorsPlugin);
  await app.register(securityPlugin, { env });
  await app.register(authPlugin, deps.keyResolver ? { env, keyResolver: deps.keyResolver } : { env });
  await app.register(rateLimitPlugin);
  await app.register(supabasePlugin, deps.supabase ? { env, factory: deps.supabase } : { env });
  await app.register(quotaPlugin);
  await app.register(multipart);
  await app.register(ssePlugin);

  const aiRouter = deps.aiRouter ?? createAiRouter({ env, logger: baseLogger });
  const lessonStore = new LessonStore(app, env.NODE_ENV === "development" && env.DEMO_FIXTURE_FALLBACK);
  const lessonHub = new LessonStreamHub(baseLogger);
  const lessonRunner = createLessonRunner({
    env,
    logger: baseLogger,
    router: aiRouter,
    store: lessonStore,
    hub: lessonHub,
    ...(deps.ingestor ? { ingestor: deps.ingestor } : {}),
  });

  // One TTS service (and one LRU cache) per process.
  const ttsService = deps.ttsService !== undefined ? deps.ttsService : createTtsService(env);

  app.decorate("aiRouter", aiRouter);
  app.decorate("lessonStore", lessonStore);
  app.decorate("lessonHub", lessonHub);
  app.decorate("lessonRunner", lessonRunner);

  app.addHook("onClose", async () => {
    lessonHub.closeAll();
  });

  await app.register(healthRoutes);
  // Public-capable demo endpoints: enforce strict owner auth for all UUID/user-owned data inside each route.
  await app.register(demoRoutes, { env });
  await app.register(qaRoutes, { env });
  await app.register(async (v1) => {
    v1.addHook("onRequest", v1.requireOwner); // no unauthenticated user-owned /v1/* (S-20)
    await v1.register(lessonsRoutes, { env });
    await v1.register(lessonPagesRoutes);
    await v1.register(sttRoutes, deps.sttFetch ? { env, fetchImpl: deps.sttFetch } : { env });
    await v1.register(ttsRoutes, { tts: ttsService, env });
    await v1.register(providersRoutes, {
      ...(deps.providerTestFetch ? { fetchImpl: deps.providerTestFetch } : {}),
      ...(env.MAKRON_BASE_URL ? { makronBaseUrl: env.MAKRON_BASE_URL } : {}),
    });
    await v1.register(
      liveVoiceRoutes({
        enabled: env.ENABLE_GEMINI_LIVE,
        hasGeminiKey: Boolean(env.GEMINI_API_KEY),
        model: env.LIVE_MODEL,
        ttsEnabled: Boolean(ttsService),
        illustrationsEnabled:
          env.ILLUSTRATIONS_ENABLED &&
          Boolean(
            (env.CLOUDFLARE_ACCOUNT_ID ?? env.CF_ACCOUNT_ID) &&
              (env.CLOUDFLARE_API_TOKEN ?? env.CF_API_TOKEN) &&
              (env.CLOUDFLARE_IMAGE_MODEL ?? env.CF_IMAGE_MODEL),
          ),
      }),
    );
  });

  return app;
}

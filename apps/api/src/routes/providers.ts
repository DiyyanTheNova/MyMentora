// ---- Path: /apps/api/src/routes/providers.ts ----
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  ApiErrorSchema,
  ProviderTestRequestSchema,
  ProviderTestResponseSchema,
} from "@tutor/shared";
import { sendError } from "../lib/respond-error";
import { testByokProviderConnection } from "../services/ai/byok";

export interface ProvidersRoutesOptions {
  fetchImpl?: typeof fetch;
  makronBaseUrl?: string;
}

export const providersRoutes: FastifyPluginAsync<ProvidersRoutesOptions> = async (app, opts) => {
  const r = app.withTypeProvider<ZodTypeProvider>();

  /**
   * POST /v1/providers/test
   * Runs a tiny 1-token HTTPS ping against the chosen external provider.
   * Never logs or persists the supplied API key.
   */
  r.post(
    "/v1/providers/test",
    {
      config: { rateLimit: { max: 12, timeWindow: "1 minute" } },
      schema: {
        body: ProviderTestRequestSchema,
        response: {
          200: ProviderTestResponseSchema,
          400: ApiErrorSchema,
          401: ApiErrorSchema,
          429: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!request.owner) {
        return sendError(reply, request, "unauthorized");
      }

      const result = await testByokProviderConnection(request.body, {
        ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
        ...(opts.makronBaseUrl ? { makronBaseUrl: opts.makronBaseUrl } : {}),
      });
      request.log.info(
        { provider: request.body.provider, model: request.body.model, ok: result.ok, status: result.status },
        "providers.test.completed",
      );
      return reply.code(200).send(result);
    },
  );
};

// ---- Path: /apps/api/src/plugins/rate-limit.ts ----
import rateLimit from "@fastify/rate-limit";
import fp from "fastify-plugin";
import type { FastifyRequest } from "fastify";
import { AppError } from "../lib/errors";

/** Per-route preset (§2.9). Key = owner id when authenticated, else IP. Global baseline below is per-IP. */
export function routeLimit(max: number, opts: { byOwner?: boolean } = {}) {
  const keyGenerator = opts.byOwner ? (req: FastifyRequest) => req.owner?.id ?? req.ip : (req: FastifyRequest) => req.ip;
  return { rateLimit: { max, timeWindow: "1 minute", keyGenerator } };
}

export const rateLimitPlugin = fp(async (app) => {
  await app.register(rateLimit, {
    global: true,
    max: 120, // S-23 global baseline per IP
    timeWindow: "1 minute",
    keyGenerator: (req) => req.ip,
    // The returned value is THROWN and mapped by plugins/errors.ts → ApiErrorSchema.
    errorResponseBuilder: () => new AppError("rate_limited"),
  });
});

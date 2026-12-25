// ---- Path: /apps/api/src/plugins/security.ts ----
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import fp from "fastify-plugin";
import type { FastifyServerOptions } from "fastify";
import type { Env } from "../config/env";

/** Constructor-time options (Fastify cannot change trustProxy after boot). */
export function fastifyServerOptions(env: Env): Pick<FastifyServerOptions, "trustProxy" | "bodyLimit" | "maxParamLength"> {
  return {
    // Trust only the immediate proxy hop (`hop === 0`); `true` would trust a client-forged X-Forwarded-For chain,
    // and numeric `1` fails closed in Fastify 5.8+.
    trustProxy: env.TRUST_PROXY ? (_address, hop) => hop === 0 : false,
    bodyLimit: 64 * 1024, // JSON limit (§2.9); multipart routes raise their own limits
    maxParamLength: 200,
  };
}

export const securityPlugin = fp<{ env: Env }>(async (app, { env }) => {
  // S-30: exact-match allowlist, no wildcard, no credentials.
  await app.register(cors, {
    origin: [env.WEB_ORIGIN],
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Authorization", "Content-Type", "Last-Event-ID", "X-Byok-Provider", "X-Byok-Model", "X-Byok-Key"],
    exposedHeaders: ["X-Request-Id", "X-Audio-Duration-Ms", "Retry-After"],
    credentials: false,
    maxAge: 600,
  });

  // S-33: API CSP is exactly default-src 'none'; frame-ancestors 'none'.
  await app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "same-site" },
    hsts: env.NODE_ENV === "production" ? { maxAge: 63_072_000, includeSubDomains: true, preload: true } : false,
    referrerPolicy: { policy: "no-referrer" },
  });

  // S-33: authed JSON/SSE must never be cached unless a route opts in explicitly (e.g. page PNGs).
  app.addHook("onSend", async (_req, reply, payload) => {
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    return payload;
  });
});

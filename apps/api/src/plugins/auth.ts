// ---- Path: /apps/api/src/plugins/auth.ts ----
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import fp from "fastify-plugin";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import type { Env } from "../config/env";
import { AppError } from "../lib/errors";

export interface Owner {
  id: string;
  isAnonymous: boolean;
  jwt: string;
}

declare module "fastify" {
  interface FastifyRequest {
    owner: Owner | null;
  }
  interface FastifyInstance {
    /** onRequest hook: 401 unless a valid Supabase JWT was presented. */
    requireOwner: (req: FastifyRequest) => Promise<void>;
  }
}

const ClaimsSchema = z.object({
  sub: z.string().uuid(),
  role: z.literal("authenticated"),
  is_anonymous: z.boolean().optional(),
});

export interface AuthOptions {
  env: Env;
  /** Injected in tests; defaults to the project's remote JWKS. */
  keyResolver?: JWTVerifyGetKey;
}

/**
 * S-20. Identifies the caller (never rejects by itself, so the rate limiter that runs next can key on owner-or-IP).
 * Asymmetric algorithms only: HS256 "legacy" secrets are never accepted.
 */
export const authPlugin = fp<AuthOptions>(async (app, { env, keyResolver }) => {
  const keys: JWTVerifyGetKey =
    keyResolver ?? createRemoteJWKSet(new URL(env.SUPABASE_JWKS_URL), { cooldownDuration: 30_000, timeoutDuration: 5_000 });
  const issuer = `${env.SUPABASE_URL}/auth/v1`;

  app.decorateRequest("owner", null);

  app.addHook("onRequest", async (req) => {
    const header = req.headers.authorization;
    if (!header || !/^Bearer\s+\S+$/i.test(header)) return;
    const token = header.replace(/^Bearer\s+/i, "");
    try {
      const { payload } = await jwtVerify(token, keys, {
        issuer,
        audience: "authenticated",
        algorithms: ["ES256", "RS256", "EdDSA"],
        clockTolerance: 5,
      });
      const claims = ClaimsSchema.safeParse(payload);
      if (!claims.success) return;
      req.owner = { id: claims.data.sub, isAnonymous: claims.data.is_anonymous === true, jwt: token };
    } catch {
      req.owner = null; // bad/expired/forged → unauthenticated; requireOwner turns that into 401
    }
  });

  app.decorate("requireOwner", async (req: FastifyRequest) => {
    if (!req.owner) throw new AppError("unauthorized");
  });
});

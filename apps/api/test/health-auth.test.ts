// ---- Path: /apps/api/test/health-auth.test.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FastifyInstance } from "fastify";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type KeyLike } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { ApiErrorSchema } from "@tutor/shared";
import { buildApp } from "../src/app";
import { EnvError, loadEnv } from "../src/config/env";
import type { SupabaseFactory } from "../src/plugins/supabase";

const BASE_ENV = {
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-key",
  WEB_ORIGIN: "http://localhost:3000",
};
const ISS = "https://example.supabase.co/auth/v1";
const UID = "11111111-1111-4111-8111-111111111111";
const LESSON = "22222222-2222-4222-8222-222222222222";

type Result = { data: unknown; error: { message: string } | null };

/** Tiny chainable + thenable stand-in for a PostgREST query builder. */
function query(result: Result) {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "limit", "order", "abortSignal", "in"]) q[m] = () => q;
  q.maybeSingle = async () => result;
  q.then = (res: (v: Result) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(result).then(res, rej);
  return q;
}

function fakeSupabase(o: { lessons?: Result; ping?: Result; rpc?: Result } = {}): SupabaseFactory {
  const client = {
    from: (t: string) => query(t === "profiles" ? (o.ping ?? { data: [], error: null }) : (o.lessons ?? { data: null, error: null })),
    rpc: async () => o.rpc ?? { data: null, error: null },
  } as unknown as SupabaseClient;
  return { admin: client, userClient: () => client };
}

let privateKey: KeyLike;
let otherPrivateKey: KeyLike;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  const other = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "ES256", use: "sig" };
  jwks = createLocalJWKSet({ keys: [jwk] });
});

function sign(
  claims: Record<string, unknown> = { role: "authenticated", is_anonymous: false },
  o: { key?: KeyLike; iss?: string; exp?: string; sub?: string | null } = {},
) {
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setIssuer(o.iss ?? ISS)
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(o.exp ?? "1h");
  if (o.sub !== null) jwt.setSubject(o.sub ?? UID);
  return jwt.sign(o.key ?? privateKey);
}

async function makeApp(supabase = fakeSupabase(), envOverrides: Record<string, string> = {}): Promise<FastifyInstance> {
  const app = await buildApp({ env: loadEnv({ ...BASE_ENV, ...envOverrides }), keyResolver: jwks, supabase });
  app.get("/whoami", { onRequest: app.requireOwner }, async (req) => ({ id: req.owner?.id, anon: req.owner?.isAnonymous }));
  app.get("/boom", async () => {
    throw new Error("password=hunter2 at /srv/secret/path.ts");
  });
  app.get("/quota-test", { onRequest: app.requireOwner }, async (req) => {
    if (!req.owner) return { ok: false };
    await app.enforceQuota(req.owner, { qa: 1 });
    return { ok: true };
  });
  return app;
}
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });

describe("loadEnv", () => {
  it("treats empty/whitespace strings as undefined and applies defaults", () => {
    const env = loadEnv({ ...BASE_ENV, GEMINI_API_KEY: "", GROQ_API_KEY: "  ", GROQ_BASE_URL: "", CLOUDFLARE_ACCOUNT_ID: "", LLM_STRONG_MODEL: "" });
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.GROQ_API_KEY).toBeUndefined();
    expect(env.CLOUDFLARE_ACCOUNT_ID).toBeUndefined();
    expect(env.LLM_STRONG_MODEL).toBeUndefined();
    expect(env.GROQ_BASE_URL).toBe("https://api.groq.com/openai/v1");
    expect(env.HOST).toBe("0.0.0.0");
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.DEMO_FIXTURE_FALLBACK).toBe(true);
    expect(env.SUPABASE_JWKS_URL).toBe("https://example.supabase.co/auth/v1/.well-known/jwks.json");
  });

  it("parses booleans and normalises WEB_ORIGIN", () => {
    const env = loadEnv({ ...BASE_ENV, TRUST_PROXY: "true", DEMO_FIXTURE_FALLBACK: "false", WEB_ORIGIN: "https://app.example.com/" });
    expect(env.TRUST_PROXY).toBe(true);
    expect(env.DEMO_FIXTURE_FALLBACK).toBe(false);
    expect(env.WEB_ORIGIN).toBe("https://app.example.com");
  });

  it("reports variable NAMES only, never values", () => {
    try {
      loadEnv({ SUPABASE_URL: "not-a-url-LEAKCHECK", SUPABASE_SERVICE_ROLE_KEY: "SECRETVALUE-LEAKCHECK" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(EnvError);
      const msg = (e as Error).message;
      expect(msg).toContain("SUPABASE_URL");
      expect(msg).toContain("SUPABASE_ANON_KEY");
      expect(msg).not.toContain("LEAKCHECK");
    }
  });
});

describe("GET /health", () => {
  it("returns {ok:true}", async () => {
    const app = await makeApp();
    const res = await app.inject({ url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it("deep=1 pings the DB (ok / down)", async () => {
    const up = await makeApp();
    expect((await up.inject({ url: "/health?deep=1" })).json()).toEqual({ ok: true, db: "ok" });

    const down = await makeApp(fakeSupabase({ ping: { data: null, error: { message: "boom" } } }));
    const res = await down.inject({ url: "/health?deep=1" });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ ok: false, db: "down" });
  });

  it("sets hardened API headers and no-store", async () => {
    const app = await makeApp();
    const res = await app.inject({ url: "/health" });
    expect(res.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(res.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["x-request-id"]).toBeTruthy();
  });

  it("rate-limits per IP (60/min) with the standard error shape", async () => {
    const app = await makeApp();
    let last = await app.inject({ url: "/health" });
    for (let i = 0; i < 60; i++) last = await app.inject({ url: "/health" });
    expect(last.statusCode).toBe(429);
    const body = ApiErrorSchema.parse(last.json());
    expect(body.error.code).toBe("rate_limited");
    expect(body.error.retryable).toBe(true);
  });
});

describe("CORS (S-30)", () => {
  it("allows only the exact WEB_ORIGIN", async () => {
    const app = await makeApp();
    const ok = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: { origin: "http://localhost:3000", "access-control-request-method": "GET" },
    });
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:3000");

    const evil = await app.inject({
      method: "OPTIONS",
      url: "/health",
      headers: { origin: "http://evil.example", "access-control-request-method": "GET" },
    });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("auth (S-20)", () => {
  const pagesUrl = `/v1/lessons/${LESSON}/pages/1`;

  it("401s with ApiErrorSchema when no token is sent", async () => {
    const app = await makeApp();
    const res = await app.inject({ url: pagesUrl });
    expect(res.statusCode).toBe(401);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe("unauthorized");
  });

  it.each([
    ["garbage token", async () => "not.a.jwt"],
    ["expired token", async () => sign(undefined, { exp: "-1h" })],
    ["wrong issuer", async () => sign(undefined, { iss: "https://evil.example/auth/v1" })],
    ["forged signature (unknown key)", async () => sign(undefined, { key: otherPrivateKey })],
    ["anon-role token without sub", async () => sign({ role: "anon" }, { sub: null })],
    ["non-uuid subject", async () => sign(undefined, { sub: "not-a-uuid" })],
  ])("401s for %s", async (_name, make) => {
    const app = await makeApp();
    const res = await app.inject({ url: "/whoami", headers: bearer(await make()) });
    expect(res.statusCode).toBe(401);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe("unauthorized");
  });

  it("accepts a valid token and exposes owner id / anonymity", async () => {
    const app = await makeApp();
    const user = await app.inject({ url: "/whoami", headers: bearer(await sign()) });
    expect(user.json()).toEqual({ id: UID, anon: false });
    const guest = await app.inject({ url: "/whoami", headers: bearer(await sign({ role: "authenticated", is_anonymous: true })) });
    expect(guest.json()).toEqual({ id: UID, anon: true });
  });

  it("returns 404 (not 403) for a lesson the caller cannot see", async () => {
    const app = await makeApp(fakeSupabase({ lessons: { data: null, error: null } }));
    const res = await app.inject({ url: pagesUrl, headers: bearer(await sign()) });
    expect(res.statusCode).toBe(404);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe("not_found");
  });

  it("returns 404 when RLS-visible row belongs to another owner (defence in depth)", async () => {
    const row = {
      id: LESSON,
      owner_id: "33333333-3333-4333-8333-333333333333",
      source_lesson_id: null,
      source_kind: "pdf",
      pdf_storage_path: `${LESSON}/source.pdf`,
      pdf_page_count: 5,
    };
    const app = await makeApp(fakeSupabase({ lessons: { data: row, error: null } }));
    const res = await app.inject({ url: pagesUrl, headers: bearer(await sign()) });
    expect(res.statusCode).toBe(404);
  });

  it("returns 404 for a page beyond the document and 400 for a malformed id", async () => {
    const row = {
      id: LESSON,
      owner_id: UID,
      source_lesson_id: null,
      source_kind: "pdf",
      pdf_storage_path: `${LESSON}/source.pdf`,
      pdf_page_count: 3,
    };
    const app = await makeApp(fakeSupabase({ lessons: { data: row, error: null } }));
    const beyond = await app.inject({ url: `/v1/lessons/${LESSON}/pages/9`, headers: bearer(await sign()) });
    expect(beyond.statusCode).toBe(404);
    const bad = await app.inject({ url: "/v1/lessons/nope/pages/1", headers: bearer(await sign()) });
    expect(bad.statusCode).toBe(400);
    expect(ApiErrorSchema.parse(bad.json()).error.code).toBe("validation_failed");
  });
});

describe("error hygiene (S-44)", () => {
  it("never leaks messages, stacks or paths from unexpected errors", async () => {
    const app = await makeApp();
    const res = await app.inject({ url: "/boom" });
    expect(res.statusCode).toBe(500);
    const text = res.body;
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("/srv/secret");
    expect(text).not.toContain("at ");
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe("generation_failed");
  });

  it("unknown routes use the standard 404 shape", async () => {
    const app = await makeApp();
    const res = await app.inject({ url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe("not_found");
  });
});

describe("quota (S-24)", () => {
  const usage = (qa: number) => ({ data: { owner_id: UID, lessons: 0, qa, ocr_pages: 0, tts_chars: 0, stt_seconds: 0 }, error: null });

  it("allows usage at or under the guest limit", async () => {
    const app = await makeApp(fakeSupabase({ rpc: usage(30) }));
    const res = await app.inject({ url: "/quota-test", headers: bearer(await sign({ role: "authenticated", is_anonymous: true })) });
    expect(res.statusCode).toBe(200);
  });

  it("429 quota_exceeded over the guest limit, but the same count is fine for a permanent user", async () => {
    const app = await makeApp(fakeSupabase({ rpc: usage(31) }));
    const guest = await app.inject({ url: "/quota-test", headers: bearer(await sign({ role: "authenticated", is_anonymous: true })) });
    expect(guest.statusCode).toBe(429);
    expect(ApiErrorSchema.parse(guest.json()).error.code).toBe("quota_exceeded");
    const user = await app.inject({ url: "/quota-test", headers: bearer(await sign()) });
    expect(user.statusCode).toBe(200);
  });

  it("fails CLOSED (503 capacity) when the counter RPC errors", async () => {
    const app = await makeApp(fakeSupabase({ rpc: { data: null, error: { message: "db down" } } }));
    const res = await app.inject({ url: "/quota-test", headers: bearer(await sign()) });
    expect(res.statusCode).toBe(503);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe("capacity");
  });
});

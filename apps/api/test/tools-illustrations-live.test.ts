// ---- Path: /apps/api/test/tools-illustrations-live.test.ts ----
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app";
import { loadEnv } from "../src/config/env";
import { canEnableGoogleSearch, runGoogleSearch } from "../src/services/ai/tools/google-search";
import { ReadOnlyToolExecutor } from "../src/services/ai/tools/registry";
import { verifyMath } from "../src/services/ai/tools/verify-math";
import { generateIllustration } from "../src/services/illustrations/illustrate";

const BASE_ENV = {
  NODE_ENV: "test",
  SUPABASE_URL: "https://test.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  DEMO_FIXTURE_FALLBACK: "true",
};

describe("verifyMath tool", () => {
  it("evaluates arithmetic and equalities deterministically", () => {
    expect(verifyMath({ expression: "2^3 + 4 * 5", tolerance: 1e-6 })).toEqual({
      ok: true,
      kind: "value",
      value: 28,
    });
    expect(verifyMath({ expression: "(x) => x", tolerance: 1e-6 })).toEqual({
      ok: false,
      reason: "invalid_expression",
    });
    expect(verifyMath({ expression: "2/4 = 1/2", tolerance: 1e-6 })).toEqual({
      ok: true,
      kind: "equality",
      value: 0.5,
      rhs: 0.5,
      matches: true,
    });
  });
});

describe("ReadOnlyToolExecutor", () => {
  it("validates args with Zod and enforces the 3-hop cap", async () => {
    const exec = new ReadOnlyToolExecutor({
      searchPdf: async ({ query }) => [{ page: 2, content: `Match for ${query}` }],
      requestIllustration: async () => ({ cached: false, storagePath: "illustrations/1/abc.webp" }),
    });

    const bad = await exec.execute({ name: "verify_math", args: { expression: "" } });
    expect(bad).toEqual({ ok: false, name: "unknown", error: "invalid_tool_args" });
    expect(exec.hopsUsed).toBe(0);

    const r1 = await exec.execute({ name: "verify_math", args: { expression: "3+4" } });
    const r2 = await exec.execute({ name: "search_lesson_pdf", args: { query: "fractions" } });
    const r3 = await exec.execute({ name: "request_illustration", args: { prompt: "Right triangle diagram" } });
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(r3.ok).toBe(true);
    expect(exec.hopsUsed).toBe(3);

    const r4 = await exec.execute({ name: "verify_math", args: { expression: "1+1" } });
    expect(r4).toEqual({ ok: false, name: "unknown", error: "hop_limit_exceeded" });
  });
});

describe("Gemini native google_search grounding", () => {
  it("disables google_search when untrusted PDF text is in context", () => {
    expect(canEnableGoogleSearch({ googleSearch: true, hasUntrustedPdfText: true })).toBe(false);
    expect(canEnableGoogleSearch({ googleSearch: true, hasUntrustedPdfText: false })).toBe(true);
  });

  it("attaches google_search tool and extracts verified grounding links", async () => {
    let capturedBody = "";
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      capturedBody = String(init?.body ?? "");
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: "Verified answer." }] },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: "https://example.org/math", title: "Example Math" } },
                  { web: { uri: "javascript:alert(1)", title: "Bad URI" } },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
        }),
        { status: 200 },
      );
    });

    const out = await runGoogleSearch({
      apiKey: "test-key",
      baseUrl: "https://g.test/v1beta",
      model: "gemini-3.5-flash-lite",
      query: "What is 2+2?",
      hasUntrustedPdfText: false,
      signal: new AbortController().signal,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(JSON.parse(capturedBody).tools).toEqual([{ google_search: {} }]);
    expect(out?.sources).toEqual([{ title: "Example Math", uri: "https://example.org/math" }]);
  });
});

describe("Cloudflare FLUX illustration service", () => {
  it("degrades cleanly to null when disabled or unconfigured", async () => {
    const env = loadEnv(BASE_ENV);
    const res = await generateIllustration({ env }, { lessonId: "l1", prompt: "A clean circle" });
    expect(res).toBeNull();
  });

  it("calls flux-2-klein-4b with FormData and falls back to flux-1-schnell on error", async () => {
    const samplePng = await sharp({
      create: { width: 8, height: 8, channels: 3, background: { r: 250, g: 247, b: 242 } },
    })
      .png()
      .toBuffer();

    const primaryModel = "@cf/black-forest-labs/flux-2-klein-4b";
    const fallbackModel = "@cf/black-forest-labs/flux-1-schnell";
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
      urls.push(String(url));
      expect(init?.body).toBeInstanceOf(FormData);
      if (String(url).includes(primaryModel)) {
        return new Response("upstream error", { status: 503 });
      }
      return new Response(new Uint8Array(samplePng), { status: 200, headers: { "content-type": "image/png" } });
    });

    const env = loadEnv({
      ...BASE_ENV,
      ILLUSTRATIONS_ENABLED: "true",
      CLOUDFLARE_ACCOUNT_ID: "acc-123",
      CLOUDFLARE_API_TOKEN: "cf-tok",
      CLOUDFLARE_IMAGE_MODEL: primaryModel,
      CLOUDFLARE_IMAGE_FALLBACK_MODEL: fallbackModel,
    });

    const out = await generateIllustration(
      { env, fetchImpl: fetchImpl as unknown as typeof fetch },
      { lessonId: "lesson-1", prompt: "Fraction pie chart" },
    );

    expect(out).not.toBeNull();
    expect(out?.model).toBe(fallbackModel);
    expect(urls[0]).toContain(primaryModel);
    expect(urls[1]).toContain(fallbackModel);
    expect(out?.webp.subarray(0, 4).toString("ascii")).toBe("RIFF");
  });
});

describe("POST /v1/live-voice/session", () => {
  async function setupApp(enableLive: boolean) {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = await exportJWK(publicKey);
    jwk.kid = "k1";
    jwk.alg = "ES256";
    const jwks: JSONWebKeySet = { keys: [jwk] };
    const keyResolver = createLocalJWKSet(jwks);
    const jwt = await new SignJWT({ role: "authenticated", is_anonymous: true })
      .setProtectedHeader({ alg: "ES256", kid: "k1" })
      .setIssuer("https://test.supabase.co/auth/v1")
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setAudience("authenticated")
      .setExpirationTime("1h")
      .sign(privateKey);

    const env = loadEnv({
      ...BASE_ENV,
      GEMINI_API_KEY: "secret-gemini-key",
      ENABLE_GEMINI_LIVE: enableLive ? "true" : "false",
      LIVE_MODEL: "gemini-4-live",
    });

    const app = await buildApp({ env, keyResolver });
    return { app, jwt };
  }

  it("requires auth and gates behind ENABLE_GEMINI_LIVE", async () => {
    const { app, jwt } = await setupApp(false);
    const unauth = await app.inject({ method: "POST", url: "/v1/live-voice/session", payload: {} });
    expect(unauth.statusCode).toBe(401);

    const disabled = await app.inject({
      method: "POST",
      url: "/v1/live-voice/session",
      headers: { authorization: `Bearer ${jwt}` },
      payload: {},
    });
    expect(disabled.statusCode).toBe(403);
    await app.close();
  });

  it("returns session metadata without exposing GEMINI_API_KEY when enabled", async () => {
    const { app, jwt } = await setupApp(true);
    const ok = await app.inject({
      method: "POST",
      url: "/v1/live-voice/session",
      headers: { authorization: `Bearer ${jwt}` },
      payload: { language: "en" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).not.toContain("secret-gemini-key");
    expect(ok.json()).toMatchObject({ model: "gemini-4-live", language: "en" });
    await app.close();
  });
});

// ---- Path: /apps/api/test/providers-byok.test.ts ----
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from "jose";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app";
import { loadEnv } from "../src/config/env";
import { REDACT_PATHS } from "../src/lib/logger";
import {
  clearEphemeralLessonByok,
  parseByokBody,
  parseByokHeaders,
  resolveByokOverride,
  setEphemeralLessonByok,
  takeEphemeralLessonByok,
  testByokProviderConnection,
} from "../src/services/ai/byok";
import { AnthropicProvider } from "../src/services/ai/providers/anthropic";

async function makeTestEnvAndJwt() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "test-kid";
  jwk.alg = "RS256";
  const keyResolver = createLocalJWKSet({ keys: [jwk] });
  const env = loadEnv({
    NODE_ENV: "test",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "test-anon",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role",
    WEB_ORIGIN: "http://localhost:3000",
  });
  const jwt = await new SignJWT({ role: "authenticated", is_anonymous: true })
    .setProtectedHeader({ alg: "RS256", kid: "test-kid" })
    .setSubject("11111111-1111-4111-8111-111111111111")
    .setIssuer("https://example.supabase.co/auth/v1")
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(privateKey);
  return { env, keyResolver, jwt };
}

describe("BYOK provider helpers", () => {
  it("redacts x-byok-key, byokApiKey, and x-api-key in Pino logger paths", () => {
    expect(REDACT_PATHS).toContain('req.headers["x-byok-key"]');
    expect(REDACT_PATHS).toContain('req.headers["x-api-key"]');
    expect(REDACT_PATHS).toContain("req.body.byokApiKey");
    expect(REDACT_PATHS).toContain("*.byokApiKey");
    expect(REDACT_PATHS).toContain("*.apiKey");
  });

  it("parses BYOK overrides from JSON/multipart body fields before headers", () => {
    expect(
      parseByokBody({
        byokProvider: "anthropic",
        byokModel: "claude-sonnet-5-6",
        byokApiKey: "sk-ant-body-secret-12345",
      }),
    ).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-6",
      apiKey: "sk-ant-body-secret-12345",
    });

    expect(
      resolveByokOverride(
        { byokProvider: "xai", byokModel: "grok-4.7", byokApiKey: "xai-body-key-12345" },
        { "x-byok-provider": "openai", "x-byok-model": "gpt-4o", "x-byok-key": "sk-header-key-12345" },
      )?.provider,
    ).toBe("xai");
  });

  it("parses valid external BYOK headers and ignores default/invalid headers", () => {
    expect(
      parseByokHeaders({
        "x-byok-provider": "openai",
        "x-byok-model": "gpt-4o-mini",
        "x-byok-key": "sk-test-secret-key-12345",
      }),
    ).toEqual({
      provider: "openai",
      model: "gpt-4o-mini",
      apiKey: "sk-test-secret-key-12345",
    });

    expect(parseByokHeaders({ "x-byok-provider": "default", "x-byok-model": "m", "x-byok-key": "sk-12345678" })).toBeNull();
    expect(parseByokHeaders({ "x-byok-provider": "evil", "x-byok-model": "m", "x-byok-key": "sk-12345678" })).toBeNull();
    expect(parseByokHeaders({ "x-byok-provider": "openai", "x-byok-model": "gpt-4o", "x-byok-key": "short" })).toBeNull();
  });

  it("hands off ephemeral lesson BYOK override once and clears it immediately", () => {
    setEphemeralLessonByok("lesson-abc", { provider: "anthropic", model: "claude-3-5-haiku-20241022", apiKey: "sk-ant-12345678" });
    expect(takeEphemeralLessonByok("lesson-abc")?.provider).toBe("anthropic");
    expect(takeEphemeralLessonByok("lesson-abc")).toBeNull();
    setEphemeralLessonByok("lesson-def", { provider: "xai", model: "grok-3-mini", apiKey: "xai-12345678" });
    clearEphemeralLessonByok("lesson-def");
    expect(takeEphemeralLessonByok("lesson-def")).toBeNull();
  });

  it("classifies 1-token HTTPS pings without echoing the API key", async () => {
    const secret = "sk-ant-super-secret-never-echo";
    const okFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 200 }));
    expect(
      await testByokProviderConnection(
        { provider: "anthropic", api_key: secret, model: "claude-sonnet-5-6" },
        { fetchImpl: okFetch },
      ),
    ).toEqual({ ok: true, status: "ready", message: "Connection verified.", messageKey: "api.status.ready" });

    const authFailFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(`bad key ${secret}`, { status: 401 }));
    const authFail = await testByokProviderConnection(
      { provider: "openai", api_key: secret, model: "gpt-4o-mini" },
      { fetchImpl: authFailFetch },
    );
    expect(authFail.ok).toBe(false);
    expect(authFail.status).toBe("invalid_key");
    expect(authFail.message).not.toContain(secret);

    const quotaFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 429 }));
    const quotaFail = await testByokProviderConnection(
      { provider: "deepseek", api_key: secret, model: "deepseek-chat" },
      { fetchImpl: quotaFetch },
    );
    expect(quotaFail.status).toBe("quota_exceeded");

    const netFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("ECONNREFUSED"));
    const netFail = await testByokProviderConnection(
      { provider: "gemini", api_key: secret, model: "gemini-2.5-flash" },
      { fetchImpl: netFetch },
    );
    expect(netFail.status).toBe("network_error");
  });
});

describe("POST /v1/providers/test route", () => {
  it("requires auth, validates body with Zod, and returns ping status", async () => {
    const { env, keyResolver, jwt } = await makeTestEnvAndJwt();
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}", { status: 200 }));
    const app = await buildApp({ env, keyResolver, providerTestFetch: mockFetch });

    try {
      const unauth = await app.inject({
        method: "POST",
        url: "/v1/providers/test",
        payload: { provider: "openai", api_key: "sk-12345678", model: "gpt-4o-mini" },
      });
      expect(unauth.statusCode).toBe(401);

      const bad = await app.inject({
        method: "POST",
        url: "/v1/providers/test",
        headers: { authorization: `Bearer ${jwt}` },
        payload: { provider: "openai", api_key: "x", model: "gpt-4o-mini" },
      });
      expect(bad.statusCode).toBe(400);

      const ok = await app.inject({
        method: "POST",
        url: "/v1/providers/test",
        headers: { authorization: `Bearer ${jwt}` },
        payload: { provider: "gemini", api_key: "AIzaSyTestKey12345", model: "gemini-2.5-flash" },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toEqual({
        ok: true,
        status: "ready",
        message: "Connection verified.",
        messageKey: "api.status.ready",
      });
      expect(mockFetch).toHaveBeenCalledTimes(1);
    } finally {
      await app.close();
    }
  });

  it("sends native Anthropic headers and parses SSE content_block_delta chunks", async () => {
    const encoder = new TextEncoder();
    const ssePayload = [
      'event: message_start\ndata: {"type":"message_start"}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hello "}}',
      'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"world!"}}',
      'event: message_stop\ndata: {"type":"message_stop"}',
      "",
    ].join("\n\n");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(ssePayload));
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );

    try {
      const provider = new AnthropicProvider("sk-ant-test-key-99999");
      const chunks: string[] = [];
      for await (const c of provider.stream({
        model: "claude-haiku-5-5",
        system: "Be concise",
        parts: [{ kind: "text", text: "Hi" }],
        maxOutputTokens: 32,
        temperature: 0,
        json: false,
        signal: new AbortController().signal,
      })) {
        chunks.push(c);
      }

      expect(chunks.join("")).toBe("Hello world!");
      const [url, init] = fetchSpy.mock.calls[0]!;
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      const hdrs = init?.headers as Record<string, string>;
      expect(hdrs["x-api-key"]).toBe("sk-ant-test-key-99999");
      expect(hdrs["anthropic-version"]).toBe("2023-06-01");
      const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sentBody.tools).toBeUndefined();
      expect(sentBody.stream).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("allows exact Netlify WEB_ORIGIN preflight with BYOK headers and rejects other origins", async () => {
    const netlifyOrigin = "https://lovely-fenglisu-63cd71.netlify.app";
    const { keyResolver } = await makeTestEnvAndJwt();
    const env = loadEnv({
      NODE_ENV: "test",
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "test-anon",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role",
      WEB_ORIGIN: netlifyOrigin,
    });
    const app = await buildApp({ env, keyResolver });

    try {
      for (const url of ["/v1/providers/test", "/v1/lessons", "/v1/qa"]) {
        const preflight = await app.inject({
          method: "OPTIONS",
          url,
          headers: {
            origin: netlifyOrigin,
            "access-control-request-method": "POST",
            "access-control-request-headers": "authorization,content-type,x-byok-provider,x-byok-model,x-byok-key",
          },
        });
        expect(preflight.statusCode).toBe(204);
        expect(preflight.headers["access-control-allow-origin"]).toBe(netlifyOrigin);
        expect(preflight.headers["access-control-allow-origin"]).not.toBe("*");
        const allowHeaders = String(preflight.headers["access-control-allow-headers"] ?? "").toLowerCase();
        expect(allowHeaders).toContain("x-byok-provider");
        expect(allowHeaders).toContain("x-byok-model");
        expect(allowHeaders).toContain("x-byok-key");
      }

      const evil = await app.inject({
        method: "OPTIONS",
        url: "/v1/providers/test",
        headers: {
          origin: "https://evil.example",
          "access-control-request-method": "POST",
          "access-control-request-headers": "authorization,content-type",
        },
      });
      expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});

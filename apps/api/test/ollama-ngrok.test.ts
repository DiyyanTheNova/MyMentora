// ---- Path: /apps/api/test/ollama-ngrok.test.ts ----
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { loadEnv } from "../src/config/env";
import { stripCodeFences, type ProviderError } from "../src/services/ai/provider";
import { OpenAICompatibleProvider } from "../src/services/ai/providers/openai";
import { createAiRouter } from "../src/services/ai/router";

const BASE_ENV = {
  NODE_ENV: "test",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
};

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  fatal: vi.fn(),
  trace: vi.fn(),
  child: () => silentLogger,
} as unknown as Parameters<typeof createAiRouter>[0]["logger"];

describe("Ollama + Ngrok support", () => {
  it("coerces empty OPENAI_BASE_URL to default and activates openai chain entries with OPENAI_API_KEY=ollama", () => {
    const envDefault = loadEnv({
      ...BASE_ENV,
      OPENAI_API_KEY: "ollama",
      OPENAI_BASE_URL: "  ",
      LLM_STRONG_CHAIN: "openai:qwen2.5:7b,groq:openai/gpt-oss-120b",
    });

    expect(envDefault.OPENAI_BASE_URL).toBe("https://api.openai.com/v1");
    expect(envDefault.strongChain).toEqual([{ provider: "openai", model: "qwen2.5:7b" }]);
    expect(envDefault.skippedChains).toContainEqual({
      tier: "strong",
      entry: "groq:openai/gpt-oss-120b",
      reason: "missing_provider_key",
    });

    const envNgrok = loadEnv({
      ...BASE_ENV,
      OPENAI_API_KEY: "ollama",
      OPENAI_BASE_URL: "https://demo-tunnel.ngrok-free.app/v1/",
      LLM_FAST_CHAIN: "openai:qwen2.5:7b",
    });
    expect(envNgrok.OPENAI_BASE_URL).toBe("https://demo-tunnel.ngrok-free.app/v1");
    expect(envNgrok.fastChain).toEqual([{ provider: "openai", model: "qwen2.5:7b" }]);
  });

  it("sends ngrok-skip-browser-warning header for Ngrok URLs and omits Groq reasoning params for non-Groq endpoints", async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const ollamaProvider = new OpenAICompatibleProvider(
      "ollama",
      "https://abc123.ngrok-free.app/v1",
      { name: "openai", vision: true, fetchImpl: fetchMock },
    );

    const out = await ollamaProvider.complete({
      model: "qwen2.5:7b",
      system: "Return JSON",
      parts: [{ kind: "text", text: "hi" }],
      maxOutputTokens: 200,
      temperature: 0.2,
      json: true,
      signal: new AbortController().signal,
    });

    expect(out.text).toBe('{"ok":true}');
    expect(capturedHeaders["ngrok-skip-browser-warning"]).toBe("true");
    expect(capturedBody).not.toHaveProperty("reasoning_effort");
    expect(capturedBody).not.toHaveProperty("include_reasoning");

    // Verify Groq endpoint DOES receive Groq reasoning fields without ngrok header
    const groqProvider = new OpenAICompatibleProvider(
      "gsk_test",
      "https://api.groq.com/openai/v1",
      { name: "groq", vision: false, fetchImpl: fetchMock },
    );

    await groqProvider.complete({
      model: "qwen/qwen3.8-27b",
      system: "Return JSON",
      parts: [{ kind: "text", text: "hi" }],
      maxOutputTokens: 200,
      temperature: 0.2,
      json: true,
      signal: new AbortController().signal,
    });

    expect(capturedHeaders["ngrok-skip-browser-warning"]).toBeUndefined();
    expect(capturedBody.reasoning_effort).toBe("low");
    expect(capturedBody.include_reasoning).toBe(false);
  });

  it("classifies Ngrok text/html or 502 offline responses as unavailable and immediately fails over to the next provider", async () => {
    const ngrokOfflineFetch = vi.fn<typeof fetch>(async () =>
      new Response("<html><body>ERR_NGROK_3200 Tunnel offline</body></html>", {
        status: 502,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    );

    const openai = new OpenAICompatibleProvider("ollama", "https://offline.ngrok-free.app/v1", {
      name: "openai",
      fetchImpl: ngrokOfflineFetch,
    });

    await expect(
      openai.complete({
        model: "qwen2.5:7b",
        system: "sys",
        parts: [{ kind: "text", text: "hello" }],
        maxOutputTokens: 100,
        temperature: 0,
        json: true,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ kind: "unavailable" } satisfies Partial<ProviderError>);

    const geminiComplete = vi.fn(async () => ({
      text: '<think>reasoning trace</think>\n{"answer":"sky scattering"}',
      usage: { inputTokens: 5, outputTokens: 8 },
    }));

    const env = loadEnv({
      ...BASE_ENV,
      OPENAI_API_KEY: "ollama",
      OPENAI_BASE_URL: "https://offline.ngrok-free.app/v1",
      GEMINI_API_KEY: "gem-test",
      LLM_STRONG_CHAIN: "openai:qwen2.5:7b,gemini:gemini-3.5-flash-lite",
    });

    const router = createAiRouter({
      env,
      logger: silentLogger,
      providers: {
        openai,
        gemini: {
          name: "gemini",
          vision: true,
          complete: geminiComplete,
          stream: async function* () {
            yield '{"t":"step"}';
          },
        },
      },
    });

    const res = await router.generateObject({
      role: "planner",
      tier: "strong",
      system: "Return JSON",
      parts: [{ kind: "text", text: "Why is the sky blue?" }],
      schema: z.object({ answer: z.string() }),
    });

    expect(res.value).toEqual({ answer: "sky scattering" });
    expect(geminiComplete).toHaveBeenCalledTimes(1);
    expect(res.traces.map((t) => [t.entry, t.ok, t.errorKind])).toEqual([
      ["openai:qwen2.5:7b", false, "unavailable"],
      ["gemini:gemini-3.5-flash-lite", true, undefined],
    ]);
  });

  it("strips <think>...</think> blocks cleanly in stripCodeFences", () => {
    expect(stripCodeFences('<think>\nstep 1\n</think>\n```json\n{"a":1}\n```')).toBe('{"a":1}');
  });
});

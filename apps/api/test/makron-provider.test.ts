// ---- Path: /apps/api/test/makron-provider.test.ts ----
import { CreateLessonFieldsSchema, validateCreateLessonSource } from "@tutor/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { loadEnv } from "../src/config/env";
import { testByokProviderConnection } from "../src/services/ai/byok";
import { ProviderError, type ChatProvider } from "../src/services/ai/provider";
import { MakronProvider } from "../src/services/ai/providers/makron";
import { createAiRouter } from "../src/services/ai/router";

const BASE_ENV = {
  NODE_ENV: "test",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_ANON_KEY: "anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  GEMINI_API_KEY: "gemini-test-key",
  LLM_STRONG_CHAIN: "gemini:gemini-2.5-flash",
  LLM_FAST_CHAIN: "gemini:gemini-2.5-flash",
};

const silentLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
} as const;

describe("MakronProvider & backup chain wiring", () => {
  it("formats /api/chat requests, strips markdown fences on JSON mode, and handles allKeysFailed", async () => {
    let seenUrl = "";
    let seenBody: Record<string, unknown> = {};
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      seenUrl = String(url);
      seenBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          text: '```json\n{"ok":true,"answer":42}\n```',
          allKeysFailed: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as typeof fetch;

    const provider = new MakronProvider("https://llmapi.makron.app/", { fetchImpl });
    expect(provider.name).toBe("makron");
    expect(provider.vision).toBe(false);

    const out = await provider.complete({
      model: "default",
      system: "Return JSON only",
      parts: [{ kind: "text", text: "What is 6*7?" }],
      maxOutputTokens: 256,
      temperature: 0,
      json: true,
      signal: new AbortController().signal,
    });

    expect(seenUrl).toBe("https://llmapi.makron.app/api/chat");
    expect(seenBody.stream).toBe(false);
    expect(seenBody.systemPrompt).toBe("Return JSON only");
    expect(Array.isArray(seenBody.messages)).toBe(true);
    expect(JSON.parse(out.text)).toEqual({ ok: true, answer: 42 });

    const failing = new MakronProvider("https://llmapi.makron.app", {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ text: "", allKeysFailed: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch,
    });
    await expect(
      failing.complete({
        model: "default",
        system: "sys",
        parts: [{ kind: "text", text: "hi" }],
        maxOutputTokens: 64,
        temperature: 0,
        json: false,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ kind: "unavailable" });
  });

  it("streams SSE delta chunks cleanly and falls back to JSON responses", async () => {
    const encoder = new TextEncoder();
    const ssePayload = [
      'data: {"delta":"Hello","text":"Hello"}\n\n',
      'data: {"delta":" world","text":"Hello world"}\n\n',
      'data: {"done":true,"text":"Hello world","allKeysFailed":false}\n\n',
      "data: [DONE]\n\n",
    ].join("");

    const sseFetch = (async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(ssePayload));
            controller.close();
          },
        }),
        { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
      )) as typeof fetch;

    const provider = new MakronProvider("https://llmapi.makron.app", { fetchImpl: sseFetch });
    const chunks: string[] = [];
    for await (const c of provider.stream({
      model: "default",
      system: "",
      parts: [{ kind: "text", text: "hi" }],
      maxOutputTokens: 64,
      temperature: 0.2,
      json: false,
      signal: new AbortController().signal,
    })) {
      chunks.push(c);
    }
    expect(chunks.join("")).toBe("Hello world");

    const jsonFallback = new MakronProvider("https://llmapi.makron.app", {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ text: "Fallback text", allKeysFailed: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch,
    });
    const out: string[] = [];
    for await (const c of jsonFallback.stream({
      model: "default",
      system: "",
      parts: [{ kind: "text", text: "hi" }],
      maxOutputTokens: 64,
      temperature: 0.2,
      json: false,
      signal: new AbortController().signal,
    })) {
      out.push(c);
    }
    expect(out).toEqual(["Fallback text"]);
  });

  it("appends makron:default to strong/fast chains automatically and fails over on Gemini 429", async () => {
    const envWithMakron = loadEnv({ ...BASE_ENV, MAKRON_BASE_URL: "https://llmapi.makron.app" });
    expect(envWithMakron.strongChain.at(-1)).toEqual({ provider: "makron", model: "default" });
    expect(envWithMakron.fastChain.at(-1)).toEqual({ provider: "makron", model: "default" });

    const envDisabled = loadEnv({ ...BASE_ENV, MAKRON_BASE_URL: "" });
    expect(envDisabled.strongChain.some((e) => e.provider === "makron")).toBe(false);

    const rateLimitedGemini: ChatProvider = {
      name: "gemini",
      vision: true,
      async complete() {
        throw new ProviderError("rate_limited", 429, 0, "quota exhausted");
      },
      stream() {
        return {
          [Symbol.asyncIterator]() {
            return {
              next: () => Promise.reject(new ProviderError("rate_limited", 429, 0, "quota exhausted")),
            };
          },
        };
      },
    };
    const backupMakron: ChatProvider = {
      name: "makron",
      vision: false,
      async complete() {
        return { text: '{"summary":"served by makron"}', usage: { inputTokens: 4, outputTokens: 6 } };
      },
      async *stream() {
        yield "served by makron";
      },
    };

    const router = createAiRouter({
      env: envWithMakron,
      logger: silentLogger as never,
      providers: { gemini: rateLimitedGemini, makron: backupMakron },
    });

    const result = await router.generateObject({
      role: "planner",
      tier: "strong",
      system: "Return JSON",
      parts: [{ kind: "text", text: "Explain gravity" }],
      schema: z.object({ summary: z.string() }),
    });
    expect(result.value).toEqual({ summary: "served by makron" });
    expect(result.traces.some((t) => t.entry === "makron:default" && t.ok)).toBe(true);
  });

  it("tests zero-key makron via GET /api/health", async () => {
    let seenMethod = "";
    let seenUrl = "";
    const res = await testByokProviderConnection(
      { provider: "makron", model: "default" },
      {
        makronBaseUrl: "https://llmapi.makron.app",
        fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
          seenUrl = String(url);
          seenMethod = init?.method ?? "GET";
          return new Response(JSON.stringify({ status: "ok", ready: true }), { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(seenMethod).toBe("GET");
    expect(seenUrl).toBe("https://llmapi.makron.app/api/health");
    expect(res.ok).toBe(true);
    expect(res.status).toBe("ready");
  });

  it("validates extracted_document limits on POST /v1/lessons", () => {
    const valid = CreateLessonFieldsSchema.safeParse({
      mode: "topic_explainer",
      language: "en",
      extracted_document: {
        fileName: "physics.pdf",
        pageCount: 2,
        text: "Force equals mass times acceleration.",
        chunks: [{ index: 0, page: 1, text: "Force equals mass times acceleration." }],
      },
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(validateCreateLessonSource(valid.data, false)).toBeNull();
    }

    const tooManyChunks = CreateLessonFieldsSchema.safeParse({
      mode: "topic_explainer",
      language: "en",
      extracted_document: {
        fileName: "huge.pdf",
        pageCount: 100,
        text: "abc",
        chunks: Array.from({ length: 61 }, (_, i) => ({ index: i, page: 1, text: "chunk" })),
      },
    });
    expect(tooManyChunks.success).toBe(false);
  });
});

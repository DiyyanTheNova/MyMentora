// ---- Path: /apps/api/test/muxai-provider.test.ts ----
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { loadEnv } from "../src/config/env";
import { OpenAICompatibleProvider } from "../src/services/ai/providers/openai";
import { createAiRouter } from "../src/services/ai/router";
import { StepGuard } from "../src/services/ai/step-guard";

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

describe("MuxAI dedicated provider & pipeline hardening", () => {
  it("normalizes MUXAI_BASE_URL (/v1 auto-append, trailing slash strip, blank -> undefined) independently of OPENAI_BASE_URL", () => {
    const withoutV1 = loadEnv({
      ...BASE_ENV,
      MUXAI_BASE_URL: "https://my-colab.ngrok-free.dev/",
      OPENAI_BASE_URL: "https://api.cloudflare.com/client/v4/accounts/acc123/ai/v1",
      OPENAI_API_KEY: "cf-tok",
      LLM_STRONG_CHAIN: "muxai:qwen2.5:7b,openai:@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    });

    expect(withoutV1.MUXAI_BASE_URL).toBe("https://my-colab.ngrok-free.dev/v1");
    expect(withoutV1.MUXAI_API_KEY).toBe("ollama");
    expect(withoutV1.OPENAI_BASE_URL).toBe("https://api.cloudflare.com/client/v4/accounts/acc123/ai/v1");
    expect(withoutV1.strongChain).toEqual([
      { provider: "muxai", model: "qwen2.5:7b" },
      { provider: "openai", model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast" },
    ]);

    const withV1 = loadEnv({
      ...BASE_ENV,
      MUXAI_BASE_URL: "https://my-colab.ngrok-free.dev/v1/",
      MUXAI_API_KEY: "custom-secret",
    });
    expect(withV1.MUXAI_BASE_URL).toBe("https://my-colab.ngrok-free.dev/v1");
    expect(withV1.MUXAI_API_KEY).toBe("custom-secret");

    const blank = loadEnv({
      ...BASE_ENV,
      MUXAI_BASE_URL: "   ",
    });
    expect(blank.MUXAI_BASE_URL).toBeUndefined();
    expect(blank.MUXAI_API_KEY).toBeUndefined();
  });

  it("fails over immediately from muxai to gemini/groq when Ngrok returns text/html or 502", async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const muxaiOfflineFetch = vi.fn<typeof fetch>(async (_url, init) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response("<html><body>ERR_NGROK_3200 Tunnel offline</body></html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      });
    });

    const muxai = new OpenAICompatibleProvider("ollama", "https://offline.ngrok-free.dev/v1", {
      name: "muxai",
      vision: false,
      fetchImpl: muxaiOfflineFetch,
    });

    const geminiComplete = vi.fn(async () => ({
      text: '{"answer":"Rayleigh scattering"}',
      usage: { inputTokens: 8, outputTokens: 6 },
    }));

    const env = loadEnv({
      ...BASE_ENV,
      MUXAI_BASE_URL: "https://offline.ngrok-free.dev",
      GEMINI_API_KEY: "gem-test",
      LLM_STRONG_CHAIN: "muxai:qwen2.5:7b,gemini:gemini-3.5-flash-lite",
    });

    const router = createAiRouter({
      env,
      logger: silentLogger,
      providers: {
        muxai,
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

    expect(res.value).toEqual({ answer: "Rayleigh scattering" });
    expect(capturedHeaders["ngrok-skip-browser-warning"]).toBe("true");
    expect(capturedBody).not.toHaveProperty("reasoning_effort");
    expect(capturedBody).not.toHaveProperty("include_reasoning");
    expect(geminiComplete).toHaveBeenCalledTimes(1);
    expect(res.traces.map((t) => [t.entry, t.ok, t.errorKind])).toEqual([
      ["muxai:qwen2.5:7b", false, "unavailable"],
      ["gemini:gemini-3.5-flash-lite", true, undefined],
    ]);
  });

  it("auto-repairs duplicate_step_id deterministically in StepGuard instead of dropping valid steps", () => {
    const guard = new StepGuard({
      mode: "topic_explainer",
      language: "en",
      sourceKind: "prompt",
      illustrations: false,
      teacherNotes: {
        core_objective: "Understand fractions",
        board_summary: "Intro and examples",
        worked_solution: {
          steps: [{ n: 1, explanation: "Add fractions", result: "3/4" }],
          final_answer: "3/4",
          verification: { method: "independent_resolve", passed: true, notes: "checked" },
        },
        likely_misconceptions: [],
        exam_traps: [],
        source_pages_used: [],
      },
      logger: silentLogger,
    });

    const s1 = guard.acceptRaw({ t: "slide", id: "s1", title: "Slide One", source_pages: [] });
    expect(s1?.kind).toBe("slide");

    const step1 = guard.acceptRaw({
      t: "step",
      slide_id: "s1",
      id: "s1_t1",
      speech_text: "First step explanation.",
      canvas_actions: [{ id: "a1", at: 0.2, type: "write_text", text: "Step 1", style: "body", highlight: false }],
    });
    expect(step1?.kind).toBe("step");

    const s2 = guard.acceptRaw({ t: "slide", id: "s2", title: "Slide Two", source_pages: [] });
    expect(s2?.kind).toBe("slide");

    // Reused step ID "s1_t1" on slide s2 should be repaired instead of rejected
    const step2 = guard.acceptRaw({
      t: "step",
      slide_id: "s2",
      id: "s1_t1",
      speech_text: "Second slide reusing step id.",
      canvas_actions: [{ id: "a2", at: 0.2, type: "write_text", text: "Step 2", style: "body", highlight: false }],
    });
    expect(step2?.kind).toBe("step");
    if (step2?.kind === "step") {
      expect(step2.step.id).toBe("s1_t1_1_0");
    }
    expect(guard.rejections).toHaveLength(0);
  });
});

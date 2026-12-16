// ---- Path: apps/api/test/tts-presets.test.ts ----
import { resolveSampleMode } from "@tutor/shared";
import { describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "../src/services/ai/providers/gemini";
import { resolveFixtureTtsText } from "../src/services/lessons/resolve-tts-text";
import { TtsService } from "../src/services/speech/tts";

describe("TtsService voice_preset cache isolation", () => {
  it("includes voice_preset in the SHA-256 cache key and sends prebuiltVoiceConfig", async () => {
    const seenVoices: string[] = [];
    const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body)) as {
        generationConfig?: { speechConfig?: { voiceConfig?: { prebuiltVoiceConfig?: { voiceName?: string } } } };
      };
      seenVoices.push(parsed.generationConfig?.speechConfig?.voiceConfig?.prebuiltVoiceConfig?.voiceName ?? "");
      const pcm = Buffer.alloc(16);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: pcm.toString("base64") } }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const svc = new TtsService(
      {
        apiKey: "test-key",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        model: "gemini-tts-test",
        voiceEn: "Kore",
        voiceBn: "Aoede",
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const kKore = svc.keyFor("Hold on.", "en", "Kore");
    const kLeda = svc.keyFor("Hold on.", "en", "Leda");
    expect(kKore).not.toBe(kLeda);

    await svc.generate(kKore, "Hold on.", "en", "Kore");
    await svc.generate(kLeda, "Hold on.", "en", "Leda");
    expect(seenVoices).toEqual(["Kore", "Leda"]);
  });

  it("passes pre-wrapped RIFF WAV responses through without double headers", async () => {
    const wavBuf = Buffer.alloc(44 + 4800);
    wavBuf.write("RIFF", 0, "ascii");
    wavBuf.writeUInt32LE(wavBuf.length - 8, 4);
    wavBuf.write("WAVE", 8, "ascii");
    wavBuf.writeUInt32LE(48000, 28); // 24 kHz mono 16-bit byteRate = 48000 bytes/sec -> 100ms

    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: wavBuf.toString("base64") } }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const svc = new TtsService(
      {
        apiKey: "test-key",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        model: "gemini-3.8-flash-lite-tts",
        voiceEn: "Kore",
        voiceBn: "Aoede",
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const audio = await svc.generate(svc.keyFor("Hi", "en", "Leda"), "Hi", "en", "Leda");
    expect(audio.wav.length).toBe(wavBuf.length);
    expect(audio.durationMs).toBe(100);
  });

  it("resolves server-owned Sample Lesson step and QA text for built-in modes", () => {
    const stepText = resolveFixtureTtsText("topic_explainer", {
      lesson_id: "topic_explainer",
      language: "en",
      ref: { kind: "step", slide_index: 0, step_index: 0 },
    });
    expect(typeof stepText).toBe("string");
    expect((stepText ?? "").length).toBeGreaterThan(5);

    const qaText = resolveFixtureTtsText(
      "topic_explainer",
      {
        lesson_id: "topic_explainer",
        language: "en",
        ref: { kind: "qa", request_id: "11111111-1111-4111-8111-111111111111", n: 0 },
      },
      [{ speech_text: "Sample QA reply" }],
    );
    expect(qaText).toBe("Sample QA reply");
  });

  it("maps sample slugs, modes, and fixture UUIDs cleanly and omits legacy thinkingConfig in Gemini requests", async () => {
    expect(resolveSampleMode("fractions")).toBe("topic_explainer");
    expect(resolveSampleMode("equations")).toBe("socratic_helper");
    expect(resolveSampleMode("sky")).toBe("topic_explainer");
    expect(resolveSampleMode("triangle")).toBe("exam_prep");
    expect(resolveSampleMode("00000000-0000-4000-8000-000000000001")).toBe("topic_explainer");
    expect(resolveSampleMode("not-a-sample")).toBeNull();

    let sentBody: Record<string, unknown> = {};
    const fakeFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const gem = new GeminiProvider("k", "https://example.test", fakeFetch as unknown as typeof fetch);
    await gem.complete({
      model: "gemini-3.8-flash",
      system: "sys",
      parts: [{ kind: "text", text: "hi" }],
      maxOutputTokens: 64,
      temperature: 0.2,
      json: false,
      signal: new AbortController().signal,
    });
    const genCfg = sentBody.generationConfig as Record<string, unknown>;
    expect(genCfg.thinkingConfig).toBeUndefined();
    expect(genCfg.candidateCount).toBeUndefined();
  });

  it("fails over across TTS_FALLBACK_MODELS on HTTP 429/503 and wraps raw PCM cleanly", async () => {
    const seenModels: string[] = [];
    const pcm = Buffer.alloc(4800);
    const fetchImpl = vi.fn(async (url: unknown) => {
      const m = /models\/([^:]+):/.exec(String(url))?.[1] ?? "";
      seenModels.push(m);
      if (m === "gemini-3.8-flash-lite-tts") {
        return new Response("rate limited", { status: 429 });
      }
      if (m === "gemini-3.8-flash-tts") {
        return new Response("overloaded", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm.toString("base64") } }] } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const svc = new TtsService(
      {
        apiKey: "test-key",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta",
        model: "gemini-3.8-flash-lite-tts",
        fallbackModels: ["gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts"],
        voiceEn: "Kore",
        voiceBn: "Aoede",
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );

    const out = await svc.generate(svc.keyFor("Step 1", "en", "Kore"), "Step 1", "en", "Kore");
    expect(seenModels).toEqual([
      "gemini-3.8-flash-lite-tts",
      "gemini-3.8-flash-tts",
      "gemini-2.5-flash-preview-tts",
    ]);
    expect(out.wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(out.durationMs).toBe(100);
  });
});

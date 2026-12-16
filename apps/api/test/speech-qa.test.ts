// ---- Path: /apps/api/test/speech-qa.test.ts ----
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { BRIDGE_PHRASES, TeacherNotesSchema, type TeacherNotes, type TtsRequest } from "@tutor/shared";
import { inspectPng, reencodePng } from "../src/lib/png-validate";
import { describeBoardUpTo } from "../src/services/ai/circle-inspect";
import { ProviderError } from "../src/services/ai/provider";
import { JsonObjectScanner, guardQaStep, streamQaAnswer, type QaStreamEvent, type QaStreamInput } from "../src/services/ai/qa-stream";
import type { AiRouter, ObjectCallArgs } from "../src/services/ai/router";
import { parseLooseProtocol, type LessonRow } from "../src/services/lessons/access";
import { resolveTtsText } from "../src/services/lessons/resolve-tts-text";
import {
  ALLOWED_AUDIO_MIME,
  confidenceFromSegments,
  normalizeMime,
  sniffAudioContainer,
  transcribeAudio,
} from "../src/services/speech/stt";
import { WavLruCache, TtsService, ttsCacheKey } from "../src/services/speech/tts";
import { pcm16ToWav, pcmDurationMs } from "../src/services/speech/wav";

/* ───────── helpers ───────── */

const logger = { warn: () => undefined, debug: () => undefined };

const NOTES: TeacherNotes = TeacherNotesSchema.parse({
  core_objective: "Solve x + 5 = 12",
  board_summary: "One slide: isolate x.",
  worked_solution: {
    steps: [{ n: 1, explanation: "Subtract 5 from both sides", result: "x = 7" }],
    final_answer: "x = 7",
    verification: { method: "back_substitution", passed: true, notes: "7 + 5 = 12" },
  },
  likely_misconceptions: [],
  exam_traps: [],
  source_pages_used: [],
});

function fakeRouter(opts: {
  chunks?: string[];
  streamError?: boolean;
  escalation?: unknown;
  onStream?: () => void;
}): AiRouter {
  return {
    hasAvailableEntries: () => true,
    streamText() {
      opts.onStream?.();
      return (async function* () {
        if (opts.streamError) throw new ProviderError("unavailable", 503);
        for (const c of opts.chunks ?? []) yield { chunk: c, entry: "fake:model" };
      })();
    },
    async generateObject<T>(args: ObjectCallArgs<T>) {
      if (opts.escalation === undefined) throw new ProviderError("unavailable", 503);
      return { value: args.schema.parse(opts.escalation), traces: [] };
    },
    embed: async () => [],
    embedText: async () => [],
  };
}

function baseInput(router: AiRouter, over: Partial<QaStreamInput> = {}): QaStreamInput {
  return {
    router,
    logger,
    mode: "topic_explainer",
    language: "en",
    context: "raise_hand",
    question: "Why subtract 5?",
    findings: null,
    boardDescription: "",
    boardSummary: null,
    notes: null,
    chunks: [],
    hintLevel: 0,
    reveal: false,
    ...over,
  };
}

async function collect(gen: AsyncGenerator<QaStreamEvent>): Promise<QaStreamEvent[]> {
  const out: QaStreamEvent[] = [];
  for await (const e of gen) out.push(e);
  return out;
}

const stepLine = (id: string, speech: string, extra = "") =>
  `{"t":"step","id":"${id}","speech_text":"${speech}"${extra}}\n`;
const META = `{"t":"meta","expects_reply":false,"resolved":false}\n`;

/* ───────── wav ───────── */

describe("wav", () => {
  it("writes a valid RIFF/WAVE header and exact duration", () => {
    const pcm = Buffer.alloc(48_000); // 24 000 samples = 1 s
    const wav = pcm16ToWav(pcm);
    expect(wav.toString("ascii", 0, 4)).toBe("RIFF");
    expect(wav.toString("ascii", 8, 12)).toBe("WAVE");
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.readUInt32LE(40)).toBe(48_000);
    expect(wav.length).toBe(44 + 48_000);
    expect(pcmDurationMs(48_000)).toBe(1000);
  });
});

/* ───────── png ───────── */

describe("png validation (S-27)", () => {
  const limits = { maxBytes: 4 * 1024 * 1024, minDim: 200, maxDim: 2400 };

  it("accepts a real PNG and re-encodes it", async () => {
    const png = await sharp({ create: { width: 300, height: 240, channels: 3, background: "#fff" } }).png().toBuffer();
    expect(inspectPng(png, limits)).toEqual({ ok: true, width: 300, height: 240 });
    const out = await reencodePng(png);
    expect(out.width).toBe(300);
  });

  it("rejects wrong magic, tiny images and oversize buffers", async () => {
    expect(inspectPng(Buffer.from("not a png at all, definitely not a png file"), limits)).toMatchObject({ ok: false, reason: "not_png" });
    const small = await sharp({ create: { width: 100, height: 100, channels: 3, background: "#fff" } }).png().toBuffer();
    expect(inspectPng(small, limits)).toMatchObject({ ok: false, reason: "bad_dimensions" });
    expect(inspectPng(small, { ...limits, maxBytes: 10 })).toMatchObject({ ok: false, reason: "too_large" });
  });
});

/* ───────── stt ───────── */

describe("stt", () => {
  it("sniffs containers and normalises MIME", () => {
    expect(sniffAudioContainer(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("webm");
    expect(sniffAudioContainer(Buffer.from("OggS\0\0\0\0\0\0\0\0"))).toBe("ogg");
    expect(sniffAudioContainer(Buffer.from("RIFF\0\0\0\0WAVEfmt "))).toBe("wav");
    expect(sniffAudioContainer(Buffer.from("\0\0\0\0ftypisom\0\0"))).toBe("mp4");
    expect(sniffAudioContainer(Buffer.from("MZ this is an exe renamed .webm"))).toBeNull();
    expect(ALLOWED_AUDIO_MIME.has(normalizeMime("Audio/WebM;codecs=opus"))).toBe(true);
    expect(ALLOWED_AUDIO_MIME.has("application/pdf")).toBe(false);
  });

  it("computes confidence from avg_logprob", () => {
    expect(confidenceFromSegments(undefined)).toBe(0.5);
    expect(confidenceFromSegments([{ avg_logprob: 0 }])).toBe(1);
    expect(confidenceFromSegments([{ avg_logprob: -0.5 }, { avg_logprob: -0.5 }])).toBeCloseTo(Math.exp(-0.5), 5);
  });

  it("returns the transcript and zero-fills the audio buffer afterwards", async () => {
    const audio = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const fetchImpl = vi.fn<(input: unknown, init?: RequestInit) => Promise<Response>>(async () =>
      new Response(JSON.stringify({ text: " hello there ", segments: [{ avg_logprob: -0.1 }] }), { status: 200 }),
    ) as unknown as typeof fetch;
    const out = await transcribeAudio({
      config: { apiKey: "k", baseUrl: "https://stt.test/v1", model: "m" },
      audio,
      container: "webm",
      language: "en",
      fetchImpl,
    });
    expect(out.transcript).toBe("hello there");
    expect(out.confidence).toBeGreaterThan(0.85);
    expect(audio.every((b) => b === 0)).toBe(true);
    const call = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(call[0]).toBe("https://stt.test/v1/audio/transcriptions");
    expect(String(JSON.stringify(call[1].headers))).toContain("Bearer k");
  });

  it("maps upstream 429 to a failover-able ProviderError", async () => {
    const fetchImpl = (async () => new Response("{}", { status: 429, headers: { "retry-after": "3" } })) as unknown as typeof fetch;
    await expect(
      transcribeAudio({
        config: { apiKey: "k", baseUrl: "https://stt.test/v1", model: "m" },
        audio: Buffer.alloc(16, 1),
        container: "wav",
        language: "bn",
        fetchImpl,
      }),
    ).rejects.toMatchObject({ kind: "rate_limited" });
  });
});

/* ───────── tts ───────── */

describe("tts", () => {
  it("evicts least-recently-used entries over the byte budget", () => {
    const cache = new WavLruCache(100);
    const mk = (n: number) => ({ wav: Buffer.alloc(n), durationMs: 1, contentType: "audio/wav" as const });
    cache.set("a", mk(40));
    cache.set("b", mk(40));
    cache.get("a"); // a is now most recent
    cache.set("c", mk(40)); // evicts b
    expect(cache.get("b")).toBeNull();
    expect(cache.get("a")).not.toBeNull();
    expect(cache.totalBytes).toBeLessThanOrEqual(100);
  });

  it("keys differ by voice and language", () => {
    const base = { provider: "gemini", model: "m", voice: "v1", lang: "en", text: "hi" };
    expect(ttsCacheKey(base)).toBe(ttsCacheKey({ ...base }));
    expect(ttsCacheKey(base)).not.toBe(ttsCacheKey({ ...base, voice: "v2" }));
    expect(ttsCacheKey(base)).not.toBe(ttsCacheKey({ ...base, lang: "bn" }));
  });

  it("calls Gemini once for concurrent identical requests, then serves from cache", async () => {
    const pcm = Buffer.alloc(4800);
    const fetchImpl = vi.fn<(input: unknown, init?: RequestInit) => Promise<Response>>(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcm.toString("base64") } }] } }],
        }),
        { status: 200 },
      ),
    );
    const svc = new TtsService(
      { apiKey: "k", baseUrl: "https://g.test/v1beta", model: "m", voiceEn: "Kore", voiceBn: "Puck" },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    const key = svc.keyFor("Hello", "en");
    expect(svc.cached(key)).toBeNull();
    const [a, b] = await Promise.all([svc.generate(key, "Hello", "en"), svc.generate(key, "Hello", "en")]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(a.durationMs).toBe(100);
    expect(b.wav.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(svc.cached(key)).not.toBeNull();
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(String(JSON.stringify(init.headers))).toContain("x-goog-api-key");
  });
});

/* ───────── resolve-tts-text (D19) ───────── */

function fakeClient(tables: Record<string, unknown>): SupabaseClient {
  return {
    from(table: string) {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({ data: tables[table] ?? null, error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

const lessonRow: LessonRow = {
  id: "11111111-1111-4111-8111-111111111111",
  mode: "topic_explainer",
  language: "en",
  sourceKind: "prompt",
  sourceLessonId: null,
  protocol: parseLooseProtocol({
    slides: [{ id: "s1", title: "T", steps: [{ id: "s1_t1", speech_text: "Speak this.", tts_text: "Say this aloud.", canvas_actions: [] }] }],
  }),
};

describe("resolveTtsText", () => {
  const base = { lesson_id: lessonRow.id, language: "en" as const };

  it("resolves step text from the stored protocol (tts_text wins)", async () => {
    const req: TtsRequest = { ...base, ref: { kind: "step", slide_index: 0, step_index: 0 } };
    expect(await resolveTtsText(fakeClient({}), lessonRow, req)).toBe("Say this aloud.");
  });

  it("returns null for a missing step", async () => {
    const req: TtsRequest = { ...base, ref: { kind: "step", slide_index: 3, step_index: 0 } };
    expect(await resolveTtsText(fakeClient({}), lessonRow, req)).toBeNull();
  });

  it("resolves bridge phrases from bridge-phrases.ts only", async () => {
    const req: TtsRequest = { ...base, ref: { kind: "bridge", key: "resume" } };
    expect(await resolveTtsText(fakeClient({}), lessonRow, req)).toBe(BRIDGE_PHRASES.en.resume);
  });

  it("resolves a stored qa step", async () => {
    const req: TtsRequest = {
      ...base,
      ref: { kind: "qa", request_id: "22222222-2222-4222-8222-222222222222", n: 1 },
    };
    const client = fakeClient({ qa_logs: { answer_steps: [{ speech_text: "zero" }, { speech_text: "one" }] } });
    expect(await resolveTtsText(client, lessonRow, req)).toBe("one");
    expect(await resolveTtsText(fakeClient({}), lessonRow, req)).toBeNull();
  });
});

/* ───────── board description ───────── */

describe("describeBoardUpTo", () => {
  it("lists action ids only up to the pointer", () => {
    const protocol = parseLooseProtocol({
      slides: [
        {
          id: "s1",
          title: "One",
          steps: [
            { id: "a", speech_text: "x", canvas_actions: [{ id: "a1", type: "write_text", text: "hello" }] },
            { id: "b", speech_text: "y", canvas_actions: [{ id: "b1", type: "render_latex", latex: "x^2" }] },
          ],
        },
      ],
    });
    if (!protocol) throw new Error("fixture invalid");
    const d = describeBoardUpTo(protocol, { slide_index: 0, step_index: 0 });
    expect(d.actionIds.has("a1")).toBe(true);
    expect(d.actionIds.has("b1")).toBe(false);
    expect(d.text).toContain("write_text");
  });
});

/* ───────── qa-stream ───────── */

describe("JsonObjectScanner", () => {
  it("reassembles objects cut anywhere, ignoring fences and prose", () => {
    const s = new JsonObjectScanner();
    const text = '```json\n{"a":"x}y","b":{"c":1}}\nnoise {"d":2}\n```';
    const out: string[] = [];
    for (const ch of text) out.push(...s.push(ch));
    expect(out).toEqual(['{"a":"x}y","b":{"c":1}}', '{"d":2}']);
  });
});

describe("guardQaStep", () => {
  it("rewrites ids, assigns `at`, strips citation markers, drops disallowed/unsafe actions", () => {
    const step = guardQaStep(
      {
        t: "step",
        id: "whatever",
        speech_text: "Subtract five from both sides [PDF p. 3] to isolate x.",
        wait_for_student: true,
        canvas_actions: [
          { id: "k1", type: "write_text", text: "x + 5 = 12", style: "body" },
          { id: "k2", type: "render_latex", latex: "\\href{http://evil}{x}" },
          { id: "k3", type: "check_for_understanding", prompt: "ok?", response_kind: "confirm" },
          { id: "k4", type: "render_latex", latex: "x = 12 - 5" },
        ],
      },
      0,
      "en",
    );
    expect(step).not.toBeNull();
    expect(step?.id).toBe("q1");
    expect(step?.speech_text).not.toContain("[PDF");
    expect(step?.wait_for_student).toBe(false);
    expect(step?.canvas_actions.map((a) => a.id)).toEqual(["q1_a1", "q1_a2"]);
    expect(step?.canvas_actions.every((a) => a.at !== undefined && a.at > 0)).toBe(true);
  });

  it("rejects a step in the wrong language and a step containing a URL", () => {
    expect(guardQaStep({ t: "step", speech_text: "এটি পুরোপুরি বাংলায় লেখা একটি বাক্য।" }, 0, "en")).toBeNull();
    expect(guardQaStep({ t: "step", speech_text: "Read https://evil.example now please." }, 0, "en")).toBeNull();
  });
});

describe("streamQaAnswer", () => {
  it("streams guarded steps from chunks cut mid-JSON, then done", async () => {
    const text = stepLine("a", "First, subtract five.") + stepLine("b", "Then x equals seven.") + META;
    const chunks = [text.slice(0, 17), text.slice(17, 63), text.slice(63)];
    const events = await collect(streamQaAnswer(baseInput(fakeRouter({ chunks }))));
    const steps = events.filter((e) => e.kind === "step");
    expect(steps.map((e) => (e.kind === "step" ? e.step.id : ""))).toEqual(["q1", "q2"]);
    const done = events[events.length - 1];
    expect(done?.kind).toBe("done");
    if (done?.kind === "done") {
      expect(done.escalated).toBe(false);
      expect(done.entries).toEqual(["fake:model"]);
    }
  });

  it("caps output at 5 steps", async () => {
    const text = Array.from({ length: 8 }, (_, i) => stepLine(`s${i}`, `Distinct sentence number ${i} here.`)).join("") + META;
    const events = await collect(streamQaAnswer(baseInput(fakeRouter({ chunks: [text] }))));
    expect(events.filter((e) => e.kind === "step")).toHaveLength(5);
  });

  it("socratic: substitutes a generic hint when the answer keeps leaking (and retries once)", async () => {
    let calls = 0;
    const leaky = stepLine("a", "Easy, so x = 7 is the answer.") + META;
    const events = await collect(
      streamQaAnswer(
        baseInput(fakeRouter({ chunks: [leaky], onStream: () => (calls += 1) }), {
          mode: "socratic_helper",
          context: "socratic_reply",
          notes: NOTES,
          hintLevel: 1,
        }),
      ),
    );
    expect(calls).toBe(2);
    const steps = events.flatMap((e) => (e.kind === "step" ? [e.step] : []));
    expect(steps).toHaveLength(1);
    expect(steps[0]?.speech_text).not.toContain("x = 7");
    const done = events[events.length - 1];
    expect(done?.kind === "done" && done.leakSubstituted).toBe(true);
    expect(done?.kind === "done" && done.meta.expects_reply).toBe(true);
  });

  it("socratic with reveal=true does not apply the leak guard", async () => {
    const full = stepLine("a", "So x = 7 is the full solution.") + META;
    const events = await collect(
      streamQaAnswer(baseInput(fakeRouter({ chunks: [full] }), { mode: "socratic_helper", notes: NOTES, reveal: true, hintLevel: 3 })),
    );
    const steps = events.flatMap((e) => (e.kind === "step" ? [e.step] : []));
    expect(steps[0]?.speech_text).toContain("x = 7");
  });

  it("escalates once to the strong chain when the fast chain yields nothing", async () => {
    const events = await collect(
      streamQaAnswer(
        baseInput(
          fakeRouter({
            streamError: true,
            escalation: {
              steps: [{ t: "step", id: "z", speech_text: "Here is a clear answer.", canvas_actions: [], wait_for_student: false }],
              meta: { expects_reply: false, resolved: false },
            },
          }),
        ),
      ),
    );
    const done = events[events.length - 1];
    expect(done?.kind === "done" && done.escalated).toBe(true);
    expect(events.filter((e) => e.kind === "step")).toHaveLength(1);
  });

  it("throws when both the fast stream and the escalation fail", async () => {
    await expect(collect(streamQaAnswer(baseInput(fakeRouter({ streamError: true }))))).rejects.toBeInstanceOf(ProviderError);
  });
});

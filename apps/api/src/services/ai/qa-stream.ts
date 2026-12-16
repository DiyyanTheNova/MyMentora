// ---- Path: /apps/api/src/services/ai/qa-stream.ts ----
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  CanvasActionSchema,
  LIMITS,
  QaModelMetaLineSchema,
  QaStepLineSchema,
  StepSchema,
  type Language,
  type Mode,
  type Step,
  type TeacherNotes,
} from "@tutor/shared";
import type { AiRole } from "./budget";
import type { CircleFindings, WarnLogger } from "./circle-inspect";
import { ProviderError, type ContentPart } from "./provider";
import { STRICT_LEAK_SUFFIX, buildQaSystemPrompt, buildQaUserText, type QaPromptInput } from "./prompts/qa";
import { replyLeaks, type QaChunk } from "./qa-ports";
import type { AiRouter } from "./router";

export interface QaModelMeta {
  expects_reply: boolean;
  resolved: boolean;
}

export interface QaStreamInput {
  router: AiRouter;
  logger: WarnLogger;
  mode: Mode;
  language: Language;
  context: "raise_hand" | "socratic_reply";
  question: string;
  findings: CircleFindings | null;
  boardDescription: string;
  boardSummary: string | null;
  notes: TeacherNotes | null;
  chunks: QaChunk[];
  hintLevel: number;
  reveal: boolean;
  signal?: AbortSignal | undefined;
}

export type QaStreamEvent =
  | { kind: "step"; n: number; step: Step }
  | { kind: "done"; meta: QaModelMeta; entries: string[]; escalated: boolean; leakSubstituted: boolean };

/* ───────── generic level-appropriate hints (substituted when the guard trips twice) ───────── */

const GENERIC_HINTS: Record<Language, readonly [string, string, string]> = {
  en: [
    "Let's look at the problem again. What do you already know, and what are you trying to find? Tell me in your own words.",
    "Try the first move: which rule or idea from this lesson fits what you know? Have a go and tell me what you get.",
    "You're very close. Only the last calculation is left. Use your result from the previous step and finish it yourself.",
  ],
  bn: [
    "চলো সমস্যাটা আবার দেখি। কী কী জানা আছে আর কী বের করতে হবে, নিজের ভাষায় বলো তো?",
    "প্রথম ধাপটা চেষ্টা করো: যা জানা আছে তার সঙ্গে এই পাঠের কোন নিয়মটা মেলে? চেষ্টা করে কী পেলে বলো।",
    "তুমি প্রায় পৌঁছে গেছ। শুধু শেষ হিসাবটা বাকি। আগের ধাপের ফল ব্যবহার করে নিজেই শেষ করো।",
  ],
  banglish: [
    "চলো problem-টা আবার দেখি। কী কী জানা আছে আর কী বের করতে হবে, নিজের ভাষায় বলো তো?",
    "প্রথম step-টা চেষ্টা করো: যা জানা আছে তার সঙ্গে এই lesson-এর কোন rule-টা মেলে? চেষ্টা করে কী পেলে বলো।",
    "তুমি প্রায় পৌঁছে গেছ। শুধু শেষ calculation-টা বাকি। আগের step-এর ফল ব্যবহার করে নিজেই শেষ করো।",
  ],
};

export function genericHintStep(language: Language, hintLevel: number, n: number): Step {
  const idx = Math.min(Math.max(hintLevel, 1), 3) - 1;
  const text = GENERIC_HINTS[language][idx] ?? GENERIC_HINTS[language][0];
  return StepSchema.parse({ id: `q${n + 1}`, speech_text: text, canvas_actions: [], wait_for_student: false });
}

/* ───────── streaming JSON-object scanner (copes with objects cut anywhere by the network) ───────── */

export class JsonObjectScanner {
  private depth = 0;
  private inStr = false;
  private esc = false;
  private cur = "";

  push(chunk: string): string[] {
    const out: string[] = [];
    for (const ch of chunk) {
      if (this.depth === 0) {
        if (ch === "{") {
          this.depth = 1;
          this.cur = "{";
          this.inStr = false;
          this.esc = false;
        }
        continue; // ignore fences / prose between objects
      }
      this.cur += ch;
      if (this.cur.length > 20_000) {
        this.depth = 0; // runaway object: drop it
        this.cur = "";
        continue;
      }
      if (this.inStr) {
        if (this.esc) this.esc = false;
        else if (ch === "\\") this.esc = true;
        else if (ch === '"') this.inStr = false;
        continue;
      }
      if (ch === '"') this.inStr = true;
      else if (ch === "{") this.depth += 1;
      else if (ch === "}") {
        this.depth -= 1;
        if (this.depth === 0) {
          out.push(this.cur);
          this.cur = "";
        }
      }
    }
    return out;
  }
}

/* ───────── per-step guard (Q&A flavour of step-guard, §4.4) ───────── */

const ALLOWED_QA_ACTIONS: ReadonlySet<string> = new Set(["write_text", "render_latex"]);
const CITATION_MARKER = /\s*\[PDF p\. \d{1,3}\]/g;

function languageOk(text: string, lang: Language): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 6) return true;
  const bn = letters.filter((c) => /[\u0980-\u09FF]/.test(c)).length;
  const latin = letters.filter((c) => /[A-Za-z]/.test(c)).length;
  if (lang === "en") return latin / letters.length >= 0.8;
  if (lang === "bn") return bn / letters.length >= 0.6;
  return bn > 0 && bn / letters.length >= 0.3;
}

function stripT(line: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(line).filter(([k]) => k !== "t"));
}

export function guardQaStep(raw: unknown, n: number, language: Language): Step | null {
  if (typeof raw !== "object" || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  const speech = typeof obj["speech_text"] === "string" ? obj["speech_text"].replace(CITATION_MARKER, "").trim() : "";
  if (!speech || !languageOk(speech, language)) return null;
  const tts = typeof obj["tts_text"] === "string" ? obj["tts_text"].replace(CITATION_MARKER, "").trim() : undefined;

  // Keep only individually valid, allowed actions (each checked through the real Q&A step schema).
  const rawActions = Array.isArray(obj["canvas_actions"]) ? obj["canvas_actions"] : [];
  const kept: z.infer<typeof CanvasActionSchema>[] = [];
  for (const candidate of rawActions) {
    const parsed = CanvasActionSchema.safeParse(candidate);
    if (!parsed.success || !ALLOWED_QA_ACTIONS.has(parsed.data.type)) continue;
    const probe = QaStepLineSchema.safeParse({
      t: "step",
      id: "probe",
      speech_text: "probe",
      canvas_actions: [parsed.data],
      wait_for_student: false,
    });
    if (probe.success) kept.push(parsed.data);
    if (kept.length >= 2) break;
  }

  // Server-owned ids (never collide with lesson ids) and evenly spaced `at` over (0, 0.8] (D26).
  const sid = `q${n + 1}`;
  const actions = kept.map((a, i) => ({
    ...a,
    id: `${sid}_a${i + 1}`,
    at: a.at && a.at > 0 ? a.at : Math.round(((0.8 * (i + 1)) / kept.length) * 100) / 100,
  }));

  const line = QaStepLineSchema.safeParse({
    t: "step",
    id: sid,
    speech_text: speech,
    ...(tts ? { tts_text: tts } : {}),
    canvas_actions: actions,
    wait_for_student: false,
  });
  if (!line.success) return null;
  const step = StepSchema.safeParse(stripT(line.data));
  return step.success ? step.data : null;
}

export function stepTexts(step: Step): string[] {
  const out = [step.speech_text];
  if (step.tts_text) out.push(step.tts_text);
  for (const a of step.canvas_actions) {
    if (a.type === "write_text") out.push(a.text);
    if (a.type === "render_latex") {
      out.push(a.latex);
      if (a.caption) out.push(a.caption);
    }
  }
  return out;
}

type Interpreted =
  | { kind: "step"; step: Step }
  | { kind: "meta"; meta: QaModelMeta }
  | { kind: "skip" };

function interpret(objText: string, n: number, language: Language): Interpreted {
  let json: unknown;
  try {
    json = JSON.parse(objText);
  } catch {
    return { kind: "skip" };
  }
  if (typeof json !== "object" || json === null) return { kind: "skip" };
  const t = (json as Record<string, unknown>)["t"];
  if (t === "meta") {
    const m = QaModelMetaLineSchema.safeParse(json);
    return m.success ? { kind: "meta", meta: { expects_reply: m.data.expects_reply, resolved: m.data.resolved } } : { kind: "skip" };
  }
  if (t === "step") {
    const step = guardQaStep(json, n, language);
    return step ? { kind: "step", step } : { kind: "skip" };
  }
  return { kind: "skip" };
}

const EscalationSchema = z.object({
  steps: z.array(QaStepLineSchema).min(1).max(LIMITS.QA_MAX_STEPS),
  meta: QaModelMetaLineSchema.omit({ t: true }),
});

/* ───────── the stream ───────── */

/**
 * R5/R6 + R7 + §4.7. Yields guarded steps as soon as each is complete, then one `done`.
 * Throws only when nothing usable could be produced (the route turns that into an SSE error).
 */
export async function* streamQaAnswer(i: QaStreamInput): AsyncGenerator<QaStreamEvent> {
  const promptInput: QaPromptInput = {
    mode: i.mode,
    language: i.language,
    context: i.context,
    question: i.question,
    hintLevel: i.hintLevel,
    reveal: i.reveal,
    findings: i.findings,
    boardDescription: i.boardDescription,
    boardSummary: i.boardSummary,
    notes: i.notes,
    chunks: i.chunks,
    nonce: randomUUID().replace(/-/g, ""),
  };

  const socratic = i.mode === "socratic_helper";
  const finalAnswer = i.notes?.worked_solution.final_answer ?? "";
  const guardOn = socratic && !i.reveal && finalAnswer.length > 0;
  const role: AiRole = i.context === "socratic_reply" ? "socratic_followup" : "qa_stream";
  const baseSystem = buildQaSystemPrompt(promptInput);
  const userParts: ContentPart[] = [{ kind: "text", text: buildQaUserText(promptInput) }];

  const spoken = new Set<string>();
  const entries = new Set<string>();
  let n = 0;
  let meta: QaModelMeta | null = null;
  let leakSubstituted = false;
  let escalated = false;

  const leaks = (step: Step): boolean => guardOn && replyLeaks(finalAnswer, stepTexts(step));

  const continuation = (): ContentPart[] | null => {
    if (spoken.size === 0) return null;
    return [
      ...userParts,
      {
        kind: "text",
        text: `Continue the SAME answer. These steps were already given (do not repeat them):\n${[...spoken].map((s, k) => `${k + 1}. ${s}`).join("\n")}\nWrite only the remaining steps (ids continue from q${n + 1}), then the meta line.`,
      },
    ];
  };

  let wantSubstitute = false;
  const attempts = guardOn ? 2 : 1;

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const ctl = new AbortController();
    const onParent = () => ctl.abort();
    if (i.signal) {
      if (i.signal.aborted) ctl.abort();
      else i.signal.addEventListener("abort", onParent, { once: true });
    }
    const scanner = new JsonObjectScanner();
    let stop = false;
    let retry = false;

    try {
      for await (const { chunk, entry } of i.router.streamText({
        role,
        tier: "fast",
        system: attempt > 0 ? baseSystem + STRICT_LEAK_SUFFIX : baseSystem,
        parts: userParts,
        buildContinuationParts: continuation,
        signal: ctl.signal,
      })) {
        entries.add(entry);
        for (const objText of scanner.push(chunk)) {
          const item = interpret(objText, n, i.language);
          if (item.kind === "meta") {
            meta = item.meta;
            stop = true;
            break;
          }
          if (item.kind !== "step") continue;
          if (spoken.has(item.step.speech_text)) continue; // continuation de-dupe
          if (leaks(item.step)) {
            if (n === 0 && attempt + 1 < attempts) retry = true;
            else wantSubstitute = true;
            stop = true;
            break;
          }
          yield { kind: "step", n, step: item.step };
          spoken.add(item.step.speech_text);
          n += 1;
          if (n >= LIMITS.QA_MAX_STEPS) {
            stop = true;
            break;
          }
        }
        if (stop) break;
      }
    } catch (err) {
      if (i.signal?.aborted) throw err;
      i.logger.warn({ role, kind: err instanceof ProviderError ? err.kind : "unknown" }, "qa.stream.failed");
    } finally {
      if (i.signal) i.signal.removeEventListener("abort", onParent);
      ctl.abort(); // stop the upstream request after an early exit
    }

    if (!retry) break;
  }

  if (wantSubstitute) {
    yield { kind: "step", n, step: genericHintStep(i.language, i.hintLevel, n) };
    n += 1;
    leakSubstituted = true;
    meta = { expects_reply: true, resolved: false };
  }

  // R7: nothing usable from the fast chain → ONE escalation on the strong chain (non-stream).
  if (n === 0) {
    escalated = true;
    const out = await i.router.generateObject({
      role: "escalation",
      tier: "strong",
      system: `${baseSystem}\n\nFor this call return ONE JSON object: {"steps":[<step objects as above>],"meta":{"expects_reply":bool,"resolved":bool}}.`,
      parts: userParts,
      schema: EscalationSchema,
      ...(i.signal ? { signal: i.signal } : {}),
    });
    for (const t of out.traces) entries.add(t.entry);
    for (const raw of out.value.steps) {
      const step = guardQaStep(raw, n, i.language);
      if (!step) continue;
      if (leaks(step)) {
        yield { kind: "step", n, step: genericHintStep(i.language, i.hintLevel, n) };
        n += 1;
        leakSubstituted = true;
        meta = { expects_reply: true, resolved: false };
        break;
      }
      yield { kind: "step", n, step };
      n += 1;
    }
    if (n === 0) throw new ProviderError("invalid_output", 200, undefined, "qa_no_valid_steps");
    meta ??= { expects_reply: out.value.meta.expects_reply, resolved: out.value.meta.resolved ?? false };
  }

  yield {
    kind: "done",
    meta: meta ?? { expects_reply: socratic && !i.reveal, resolved: false },
    entries: [...entries],
    escalated,
    leakSubstituted,
  };
}

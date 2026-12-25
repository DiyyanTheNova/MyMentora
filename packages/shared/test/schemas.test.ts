// ---- Path: /packages/shared/test/schemas.test.ts ----
import { describe, expect, it } from "vitest";
import {
  BRIDGE_PHRASES,
  CANVAS_ACTION_TYPES,
  CanvasActionSchema,
  CreateLessonFieldsSchema,
  INK_COLOR,
  LATEX_DENY,
  Pass2LineSchema,
  QaRequestMetaSchema,
  SseEventSchema,
  STYLE_INK,
  StepSchema,
  TOKENS,
  TtsRequestSchema,
  isSafeExpr,
  parseCitations,
  safeText,
  stripCitationMarkers,
  validateCreateLessonSource,
} from "../src";
import type { CanvasActionType } from "../src";
import { LESSON_ID, REQUEST_ID } from "./fixtures";

type Raw = Record<string, unknown>;

const quizQ = (id: string): Raw => ({
  id,
  prompt: "Pick one",
  choices: [
    { id: "a", text: "One" },
    { id: "b", text: "Two" },
    { id: "c", text: "Three" },
  ],
  correct_choice_id: "b",
  explanation: "Because two.",
});

/** One golden valid action per type. Typed as Record<CanvasActionType, …> so adding a 13th type breaks compilation here. */
const VALID: Record<CanvasActionType, Raw> = {
  write_text: { id: "a1", type: "write_text", text: "Hello", style: "heading" },
  render_latex: { id: "a1", type: "render_latex", latex: "x^2+5x+6=0" },
  plot_function: { id: "a1", type: "plot_function", functions: [{ expr: "x^2 - 4" }], x_domain: { min: -5, max: 5 } },
  draw_vector_diagram: {
    id: "a1",
    type: "draw_vector_diagram",
    space: { x_range: { min: -1, max: 5 }, y_range: { min: -1, max: 5 } },
    vectors: [
      { id: "v1", to: { x: 3, y: 4 } },
      { id: "v2", to: { x: 4, y: 0 } },
    ],
    angles: [{ between: ["v1", "v2"], label: "theta" }],
  },
  draw_timeline: {
    id: "a1",
    type: "draw_timeline",
    events: [
      { id: "e1", label: "Start", date_label: "1900" },
      { id: "e2", label: "End", date_label: "1950" },
    ],
  },
  draw_flowchart: {
    id: "a1",
    type: "draw_flowchart",
    nodes: [
      { id: "n1", label: "Start", kind: "start_end" },
      { id: "n2", label: "End", kind: "start_end" },
    ],
    edges: [{ from: "n1", to: "n2" }],
  },
  annotate_target: { id: "a1", type: "annotate_target", target_id: "a0", kind: "circle" },
  source_citation: { id: "a1", type: "source_citation", page: 3 },
  check_for_understanding: { id: "a1", type: "check_for_understanding", prompt: "Ready?", response_kind: "confirm" },
  diagnostic_quiz: { id: "a1", type: "diagnostic_quiz", questions: [quizQ("q1"), quizQ("q2")] },
  draw_fraction_model: {
    id: "a1",
    type: "draw_fraction_model",
    models: [{ id: "f1", numerator: 1, denominator: 2, recut_denominator: 4 }],
  },
  draw_geometry: {
    id: "a1",
    type: "draw_geometry",
    space: { x_range: { min: 0, max: 10 }, y_range: { min: 0, max: 10 } },
    points: [
      { id: "pa", pos: { x: 0, y: 0 }, label: "A" },
      { id: "pb", pos: { x: 4, y: 0 }, label: "B" },
      { id: "pc", pos: { x: 4, y: 3 }, label: "C" },
    ],
    segments: [
      { id: "sab", from: "pa", to: "pb" },
      { id: "sbc", from: "pb", to: "pc" },
      { id: "sca", from: "pc", to: "pa" },
    ],
    right_angles: [{ at: "pb", between: ["pa", "pc"] }],
  },
};

const BLOCKING = new Set<CanvasActionType>(["check_for_understanding", "diagnostic_quiz"]);

const stepOf = (actions: unknown[], wait = false) =>
  StepSchema.safeParse({ id: "t1", speech_text: "Okay.", canvas_actions: actions, wait_for_student: wait });

describe("canvas actions", () => {
  it("covers exactly 12 action types", () => {
    expect(CANVAS_ACTION_TYPES).toHaveLength(12);
    expect(new Set(CANVAS_ACTION_TYPES).size).toBe(12);
  });

  it.each(CANVAS_ACTION_TYPES)("accepts a valid %s (action and inside a step)", (type) => {
    expect(CanvasActionSchema.safeParse(VALID[type]).success).toBe(true);
    expect(stepOf([VALID[type]], BLOCKING.has(type)).success).toBe(true);
  });

  it("applies defaults (at=0, highlight=false)", () => {
    const a = CanvasActionSchema.parse(VALID.write_text);
    expect(a.at).toBe(0);
    if (a.type === "write_text") expect(a.highlight).toBe(false);
  });

  it("rejects unknown action types and unknown styles", () => {
    expect(CanvasActionSchema.safeParse({ id: "a1", type: "run_script", code: "1" }).success).toBe(false);
    expect(CanvasActionSchema.safeParse({ ...VALID.write_text, style: "neon" }).success).toBe(false);
  });

  it.each([
    ["URL", { text: "visit https://evil.test now" }],
    ["www link", { text: "go to www.evil.test" }],
    ["html tag", { text: "hello <b>bold</b>" }],
    ["markdown link", { text: "[click](evil)" }],
    ["bidi override", { text: "abc\u202Edef" }],
    ["control char", { text: "abc\u0007def" }],
    ["uppercase id", { id: "A1" }],
    ["id starting with digit", { id: "1a" }],
    ["at above 0.9", { at: 0.95 }],
    ["negative at", { at: -0.1 }],
  ])("rejects write_text with %s", (_name, patch) => {
    expect(CanvasActionSchema.safeParse({ ...VALID.write_text, ...patch }).success).toBe(false);
  });

  it("accepts Bangla text", () => {
    expect(CanvasActionSchema.safeParse({ ...VALID.write_text, text: "দ্বিঘাত সমীকরণ" }).success).toBe(true);
  });
});

describe("step-level semantics", () => {
  const cases: [string, Raw[], boolean][] = [
    ["latex \\href", [{ ...VALID.render_latex, latex: "\\href{x}{y}" }], false],
    ["latex \\htmlClass", [{ ...VALID.render_latex, latex: "\\htmlClass{a}{b}" }], false],
    ["latex \\newcommand", [{ ...VALID.render_latex, latex: "\\newcommand{\\a}{b}" }], false],
    ["plot alert()", [{ ...VALID.plot_function, functions: [{ expr: "alert(1)" }] }], false],
    ["plot Math.sin", [{ ...VALID.plot_function, functions: [{ expr: "Math.sin(x)" }] }], false],
    ["plot x_domain min>=max", [{ ...VALID.plot_function, x_domain: { min: 3, max: 3 } }], false],
    ["vector zero-length", [{ ...VALID.draw_vector_diagram, vectors: [{ id: "v1", to: { x: 0, y: 0 } }], angles: [] }], false],
    [
      "vector angle unknown",
      [{ ...VALID.draw_vector_diagram, angles: [{ between: ["v1", "zz"] }] }],
      false,
    ],
    [
      "vector duplicate id",
      [{ ...VALID.draw_vector_diagram, vectors: [{ id: "v1", to: { x: 1, y: 1 } }, { id: "v1", to: { x: 2, y: 2 } }], angles: [] }],
      false,
    ],
    [
      "timeline duplicate event id",
      [
        {
          ...VALID.draw_timeline,
          events: [
            { id: "e1", label: "A", date_label: "1" },
            { id: "e1", label: "B", date_label: "2" },
          ],
        },
      ],
      false,
    ],
    ["flowchart unknown node", [{ ...VALID.draw_flowchart, edges: [{ from: "n1", to: "zz" }] }], false],
    [
      "flowchart duplicate node",
      [
        {
          ...VALID.draw_flowchart,
          nodes: [
            { id: "n1", label: "A" },
            { id: "n1", label: "B" },
          ],
        },
      ],
      false,
    ],
    ["choice without choices", [{ ...VALID.check_for_understanding, response_kind: "choice" }], true],
    [
      "choices on confirm",
      [
        {
          ...VALID.check_for_understanding,
          choices: [
            { id: "a", text: "x" },
            { id: "b", text: "y" },
          ],
        },
      ],
      true,
    ],
    [
      "quiz correct_choice_id missing",
      [{ ...VALID.diagnostic_quiz, questions: [{ ...quizQ("q1"), correct_choice_id: "d" }, quizQ("q2")] }],
      true,
    ],
    ["quiz duplicate question ids", [{ ...VALID.diagnostic_quiz, questions: [quizQ("q1"), quizQ("q1")] }], true],
    ["quiz with 1 question", [{ ...VALID.diagnostic_quiz, questions: [quizQ("q1")] }], true],
    [
      "fraction numerator > denominator",
      [{ ...VALID.draw_fraction_model, models: [{ id: "f1", numerator: 5, denominator: 4 }] }],
      false,
    ],
    [
      "fraction recut not a multiple",
      [{ ...VALID.draw_fraction_model, models: [{ id: "f1", numerator: 1, denominator: 2, recut_denominator: 5 }] }],
      false,
    ],
    [
      "geometry unknown segment point",
      [{ ...VALID.draw_geometry, segments: [{ id: "s1", from: "pa", to: "zz" }], right_angles: [] }],
      false,
    ],
    [
      "geometry zero-length segment",
      [{ ...VALID.draw_geometry, segments: [{ id: "s1", from: "pa", to: "pa" }], right_angles: [] }],
      false,
    ],
    ["geometry right angle unknown point", [{ ...VALID.draw_geometry, right_angles: [{ at: "zz", between: ["pa", "pc"] }] }], false],
  ];

  it.each(cases)("rejects %s", (_name, actions, wait) => {
    expect(stepOf(actions, wait).success).toBe(false);
  });

  it("rejects duplicate action ids inside one step", () => {
    expect(stepOf([VALID.write_text, VALID.render_latex]).success).toBe(false);
  });

  it("wait_for_student must match blocking actions", () => {
    expect(stepOf([VALID.check_for_understanding], false).success).toBe(false);
    expect(stepOf([VALID.write_text], true).success).toBe(false);
  });

  it("a blocking action must be last in its step", () => {
    const after = { ...VALID.write_text, id: "a2" };
    expect(stepOf([VALID.check_for_understanding, after], true).success).toBe(false);
    expect(stepOf([after, VALID.check_for_understanding], true).success).toBe(true);
  });

  it("limits a step to 4 actions", () => {
    const five = ["a1", "a2", "a3", "a4", "a5"].map((id) => ({ ...VALID.write_text, id }));
    expect(stepOf(five).success).toBe(false);
  });
});

describe("safeText / isSafeExpr / LATEX_DENY", () => {
  it("safeText trims, bounds and rejects unsafe text", () => {
    const s = safeText(5);
    expect(s.safeParse("  hi  ").success).toBe(true);
    expect(s.safeParse("toolong").success).toBe(false);
    expect(s.safeParse("   ").success).toBe(false);
    expect(s.safeParse("javascript:x").success).toBe(false);
  });

  it.each(["x^2 - 4", "sin(x)/x", "sqrt(abs(x))+pi", "2*e^x", "log(x, 10)"])("allows expression %s", (e) => {
    expect(isSafeExpr(e)).toBe(true);
  });

  it.each(["alert(1)", "x; y", "constructor", "x['a']", "Math.sin(x)", "window"])("blocks expression %s", (e) => {
    expect(isSafeExpr(e)).toBe(false);
  });

  it("LATEX_DENY matches dangerous commands only", () => {
    expect(LATEX_DENY.test("\\href{a}{b}")).toBe(true);
    expect(LATEX_DENY.test("\\def\\x{1}")).toBe(true);
    expect(LATEX_DENY.test("\\frac{a}{b}")).toBe(false);
    expect(LATEX_DENY.test("\\definition")).toBe(false);
  });
});

describe("citations", () => {
  it("parses [PDF p. X] markers with positions", () => {
    const found = parseCitations("see [PDF p. 12] and [PDF p. 3].");
    expect(found.map((f) => f.page)).toEqual([12, 3]);
    expect(found[0]?.start).toBe(4);
  });

  it("ignores malformed markers (4 digits, no space, wrong case)", () => {
    expect(parseCitations("[PDF p. 1234] [PDF p.5] [pdf p. 5]")).toEqual([]);
  });

  it("strips markers from speech", () => {
    expect(stripCitationMarkers("Read this [PDF p. 4] carefully")).toBe("Read this carefully");
  });

  it("is stateless across calls", () => {
    expect(parseCitations("[PDF p. 1]")).toHaveLength(1);
    expect(parseCitations("[PDF p. 1]")).toHaveLength(1);
  });
});

describe("bridge phrases & tokens", () => {
  it("has all four phrases in every language", () => {
    for (const lang of ["bn", "en", "banglish"] as const) {
      for (const key of ["hand_ack", "resume", "still_there", "reveal_confirm"] as const) {
        expect(BRIDGE_PHRASES[lang][key].length).toBeGreaterThan(3);
      }
    }
  });

  it("uses Bangla script for bn and banglish, none for en", () => {
    const bangla = /[\u0980-\u09FF]/;
    expect(Object.values(BRIDGE_PHRASES.bn).every((p) => bangla.test(p))).toBe(true);
    expect(Object.values(BRIDGE_PHRASES.banglish).every((p) => bangla.test(p))).toBe(true);
    expect(Object.values(BRIDGE_PHRASES.en).some((p) => bangla.test(p))).toBe(false);
  });

  it("locks the palette and reserves amber", () => {
    expect(TOKENS.paper).toBe("#F6F0E4");
    expect(TOKENS.dotGrid).toBe("#DDD3C0");
    expect(TOKENS.card).toBe("#FBF8F1");
    expect(TOKENS.surfaceMuted).toBe("#EFE7D8");
    expect(TOKENS.border).toBe("#DFD5C3");
    expect(TOKENS.inkMuted).toBe("#5D616E");
    expect(TOKENS.dotSpacingPx).toBe(22);
    expect(TOKENS.amber).toBe("#F59E0B");
    expect(Object.values(STYLE_INK)).not.toContain(TOKENS.amber);
    expect(Object.values(INK_COLOR)).not.toContain(TOKENS.amber);
  });
});

describe("API contracts", () => {
  const base = { mode: "topic_explainer", language: "en" } as const;

  it("validateCreateLessonSource enforces exactly one source", () => {
    expect(validateCreateLessonSource(CreateLessonFieldsSchema.parse({ ...base, prompt: "hi" }), false)).toBeNull();
    expect(validateCreateLessonSource(CreateLessonFieldsSchema.parse({ ...base }), true)).toBeNull();
    expect(validateCreateLessonSource(CreateLessonFieldsSchema.parse({ ...base }), false)).not.toBeNull();
    expect(validateCreateLessonSource(CreateLessonFieldsSchema.parse({ ...base, source_lesson_id: LESSON_ID }), false)).toBeNull();
    expect(
      validateCreateLessonSource(CreateLessonFieldsSchema.parse({ ...base, source_lesson_id: LESSON_ID, prompt: "x" }), false),
    ).not.toBeNull();
  });

  const qa = {
    request_id: REQUEST_ID,
    lesson_id: LESSON_ID,
    pointer: { slide_index: 0, step_index: 1 },
    language: "banglish",
    context: "raise_hand",
    kind: "text",
    question_text: "Why?",
  };
  const snap = { width: 800, height: 600, device_pixel_ratio: 2, stroke_count: 3 };

  it("QaRequestMeta: text ok, circle needs snapshot, text must not carry one", () => {
    expect(QaRequestMetaSchema.safeParse(qa).success).toBe(true);
    expect(QaRequestMetaSchema.safeParse({ ...qa, kind: "circle", question_text: undefined }).success).toBe(false);
    expect(QaRequestMetaSchema.safeParse({ ...qa, kind: "circle", question_text: undefined, snapshot: snap }).success).toBe(true);
    expect(QaRequestMetaSchema.safeParse({ ...qa, snapshot: snap }).success).toBe(false);
    expect(QaRequestMetaSchema.safeParse({ ...qa, question_text: undefined }).success).toBe(false);
  });

  it("QaRequestMeta: reveal_solution only for socratic_reply", () => {
    expect(QaRequestMetaSchema.safeParse({ ...qa, reveal_solution: true }).success).toBe(false);
    expect(QaRequestMetaSchema.safeParse({ ...qa, context: "socratic_reply", reveal_solution: true }).success).toBe(true);
  });

  it("TtsRequest accepts references only (never raw text)", () => {
    const ok = { lesson_id: LESSON_ID, language: "bn", ref: { kind: "step", slide_index: 0, step_index: 0 } };
    expect(TtsRequestSchema.safeParse(ok).success).toBe(true);
    expect(TtsRequestSchema.safeParse({ ...ok, ref: { kind: "bridge", key: "resume" } }).success).toBe(true);
    expect(TtsRequestSchema.safeParse({ ...ok, ref: { kind: "text", text: "say anything" } }).success).toBe(false);
  });

  it("SseEvent validates lesson and Q&A events", () => {
    expect(SseEventSchema.safeParse({ event: "ping", data: {} }).success).toBe(true);
    expect(
      SseEventSchema.safeParse({
        event: "step",
        data: { slide_index: 0, step_index: 0, step: { id: "t1", speech_text: "Hi.", canvas_actions: [VALID.write_text] } },
      }).success,
    ).toBe(true);
    expect(SseEventSchema.safeParse({ event: "error", data: { code: "rate_limited", message_key: "err.rate", retryable: true } }).success).toBe(
      true,
    );
    expect(SseEventSchema.safeParse({ event: "mystery", data: {} }).success).toBe(false);
  });

  it("Pass 2 JSONL lines validate", () => {
    expect(Pass2LineSchema.safeParse({ t: "slide", id: "s1", title: "Intro", source_pages: [2] }).success).toBe(true);
    expect(Pass2LineSchema.safeParse({ t: "step", slide_id: "s1", id: "s1_t1", speech_text: "Hi.", canvas_actions: [] }).success).toBe(true);
    expect(Pass2LineSchema.safeParse({ t: "step", id: "s1_t1", speech_text: "Hi." }).success).toBe(false);
  });
});

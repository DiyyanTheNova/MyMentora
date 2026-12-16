// ---- Path: /packages/shared/test/protocol-rules.test.ts ----
import { describe, expect, it } from "vitest";
import { LessonProtocolSchema, PublicLessonProtocolSchema, TeacherNotesSchema } from "../src";
import { NOTES, STEP_ANNOTATE, STEP_TEXT, protocolFrom, stepCheck, stepQuiz, withoutNotes } from "./fixtures";

const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? "" : (r.error?.issues.map((i) => i.message).join(" | ") ?? "");

describe("teacher_notes isolation (D7 / S-15)", () => {
  it("PublicLessonProtocolSchema strips teacher_notes from a full protocol", () => {
    const full = protocolFrom("topic_explainer", [STEP_TEXT, STEP_ANNOTATE]);
    expect(LessonProtocolSchema.safeParse(full).success).toBe(true);

    const pub = PublicLessonProtocolSchema.parse(full);
    expect("teacher_notes" in pub).toBe(false);

    const json = JSON.stringify(pub);
    for (const secret of ["teacher_notes", "worked_solution", "SECRET-ANSWER", "BOARD-SECRET-SUMMARY", "board_summary"]) {
      expect(json).not.toContain(secret);
    }
  });

  it("the public schema accepts a protocol that has no notes; the internal schema requires them", () => {
    const bare = withoutNotes(protocolFrom("topic_explainer", [STEP_TEXT]));
    expect(PublicLessonProtocolSchema.safeParse(bare).success).toBe(true);
    expect(LessonProtocolSchema.safeParse(bare).success).toBe(false);
  });

  it("board_summary lives inside TeacherNotes and is required and bounded", () => {
    expect(TeacherNotesSchema.safeParse(NOTES).success).toBe(true);
    const { board_summary: _b, ...noSummary } = NOTES;
    void _b;
    expect(TeacherNotesSchema.safeParse(noSummary).success).toBe(false);
    expect(TeacherNotesSchema.safeParse({ ...NOTES, board_summary: "x".repeat(1501) }).success).toBe(false);
  });
});

describe("mode rules", () => {
  it("topic_explainer: valid with text + annotation", () => {
    expect(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, STEP_ANNOTATE])).success).toBe(true);
  });

  it("topic_explainer: at most 2 checks", () => {
    const ok = protocolFrom("topic_explainer", [STEP_TEXT, stepCheck(1), stepCheck(2)]);
    const bad = protocolFrom("topic_explainer", [STEP_TEXT, stepCheck(1), stepCheck(2), stepCheck(3)]);
    expect(LessonProtocolSchema.safeParse(ok).success).toBe(true);
    expect(messages(LessonProtocolSchema.safeParse(bad))).toContain("at most 2 check_for_understanding");
  });

  it("topic_explainer: diagnostic_quiz is forbidden", () => {
    const r = LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, stepQuiz(1)]));
    expect(messages(r)).toContain("only allowed in exam_prep");
  });

  it("socratic_helper: needs at least one check; any number allowed", () => {
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("socratic_helper", [STEP_TEXT])))).toContain("requires at least one");
    const many = protocolFrom("socratic_helper", [STEP_TEXT, stepCheck(1), stepCheck(2), stepCheck(3)]);
    expect(LessonProtocolSchema.safeParse(many).success).toBe(true);
  });

  it("exam_prep: ends with exactly one diagnostic_quiz as the final action", () => {
    expect(LessonProtocolSchema.safeParse(protocolFrom("exam_prep", [STEP_TEXT, stepQuiz(1)])).success).toBe(true);
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("exam_prep", [STEP_TEXT])))).toContain("exam_prep must end");
    expect(LessonProtocolSchema.safeParse(protocolFrom("exam_prep", [stepQuiz(1), stepQuiz(2)])).success).toBe(false);
    const stepAfter = { ...STEP_TEXT, id: "t9", canvas_actions: [{ id: "a9", type: "write_text", text: "Bye", style: "body" }] };
    expect(LessonProtocolSchema.safeParse(protocolFrom("exam_prep", [stepQuiz(1), stepAfter])).success).toBe(false);
  });
});

describe("reference & uniqueness rules", () => {
  it("annotate_target must reference an EARLIER action", () => {
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_ANNOTATE, STEP_TEXT])))).toContain("earlier action");
    const unknown = { ...STEP_ANNOTATE, canvas_actions: [{ id: "a2", type: "annotate_target", target_id: "nope", kind: "circle" }] };
    expect(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, unknown])).success).toBe(false);
  });

  it("rejects duplicate step ids and duplicate action ids across the lesson", () => {
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, STEP_TEXT])))).toContain("duplicate");
    const clash = { id: "t7", speech_text: "Again.", canvas_actions: [{ id: "a1", type: "write_text", text: "Again", style: "body" }] };
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, clash])))).toContain("duplicate action id");
  });

  it("rejects duplicate slide ids", () => {
    const p = protocolFrom("topic_explainer", [STEP_TEXT]);
    const slides = p.slides as unknown[];
    const second = { id: "s1", title: "Again", source_pages: [], steps: [{ ...STEP_ANNOTATE, id: "t8", canvas_actions: [] }] };
    expect(LessonProtocolSchema.safeParse({ ...p, slides: [...slides, second] }).success).toBe(false);
  });
});

describe("citation rules", () => {
  const cite = (page: number) => ({
    id: "t5",
    speech_text: "See the book.",
    canvas_actions: [{ id: "a5", type: "source_citation", page }],
  });
  const pdf = (used: number[]) => ({
    source: { kind: "pdf", page_count: 5 },
    teacher_notes: { ...NOTES, source_pages_used: used },
  });

  it("requires a pdf source", () => {
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, cite(3)])))).toContain("require a pdf source");
  });

  it("accepts a page that exists and is in source_pages_used", () => {
    expect(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, cite(3)], pdf([3]))).success).toBe(true);
  });

  it("rejects a page beyond the document or outside source_pages_used", () => {
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, cite(7)], pdf([7]))))).toContain("exceeds document length");
    expect(messages(LessonProtocolSchema.safeParse(protocolFrom("topic_explainer", [STEP_TEXT, cite(4)], pdf([3]))))).toContain("source_pages_used");
  });

  it("the public protocol (no notes) still enforces pdf source + page range", () => {
    const base = withoutNotes(protocolFrom("topic_explainer", [STEP_TEXT, cite(3)], { source: { kind: "pdf", page_count: 5 } }));
    expect(PublicLessonProtocolSchema.safeParse(base).success).toBe(true);
    const beyond = withoutNotes(protocolFrom("topic_explainer", [STEP_TEXT, cite(9)], { source: { kind: "pdf", page_count: 5 } }));
    expect(PublicLessonProtocolSchema.safeParse(beyond).success).toBe(false);
  });
});

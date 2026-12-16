// ---- Path: /apps/api/test/step-guard.test.ts ----
import { describe, expect, it } from "vitest";
import type { TeacherNotes } from "@tutor/shared";
import { StepGuard } from "../src/services/ai/step-guard";

const baseNotes: TeacherNotes = {
  core_objective: "Solve x + 5 = 12",
  board_summary: "Subtract 5 from both sides.",
  worked_solution: {
    steps: [{ n: 1, explanation: "Subtract 5", result: "x = 7" }],
    final_answer: "x = 7",
    verification: { method: "back_substitution", passed: true, notes: "7 + 5 = 12" },
  },
  likely_misconceptions: [],
  exam_traps: [],
  source_pages_used: [2],
};

describe("StepGuard", () => {
  it("assigns missing `at` timings evenly across (0, 0.8] and strips [PDF p. X] markers", () => {
    const guard = new StepGuard({
      mode: "topic_explainer",
      language: "en",
      sourceKind: "pdf",
      pageCount: 5,
      illustrations: false,
      teacherNotes: baseNotes,
    });

    const slideEv = guard.acceptRaw({
      t: "slide",
      id: "s1",
      title: "Linear Equations [PDF p. 2]",
      source_pages: [2, 99],
    });
    expect(slideEv?.kind).toBe("slide");
    if (slideEv?.kind === "slide") {
      expect(slideEv.slide.title).toBe("Linear Equations");
      expect(slideEv.slide.source_pages).toEqual([2]);
    }

    const stepEv = guard.acceptRaw({
      t: "step",
      slide_id: "s1",
      id: "s1_t1",
      speech_text: "Look at page two [PDF p. 2] for the equation.",
      canvas_actions: [
        { id: "a1", type: "write_text", text: "Given equation", style: "heading" },
        { id: "a2", type: "source_citation", page: 2 },
        { id: "a3", type: "source_citation", page: 4 }, // not in source_pages_used -> dropped
      ],
    });

    expect(stepEv?.kind).toBe("step");
    if (stepEv?.kind === "step") {
      expect(stepEv.step.speech_text).toBe("Look at page two for the equation.");
      expect(stepEv.step.canvas_actions).toHaveLength(2);
      expect(stepEv.step.canvas_actions[0]?.at).toBeCloseTo(0.267, 2);
      expect(stepEv.step.canvas_actions[1]?.at).toBeCloseTo(0.533, 2);
    }
  });

  it("drops individually invalid actions while preserving valid speech_text", () => {
    const guard = new StepGuard({
      mode: "topic_explainer",
      language: "en",
      sourceKind: "prompt",
      illustrations: false,
      teacherNotes: { ...baseNotes, source_pages_used: [] },
    });

    guard.acceptRaw({ t: "slide", id: "s1", title: "Plot", source_pages: [] });
    const stepEv = guard.acceptRaw({
      t: "step",
      slide_id: "s1",
      id: "s1_t1",
      speech_text: "Here is a clean valid explanation.",
      canvas_actions: [
        { id: "a1", type: "write_text", text: "Valid note", style: "body" },
        { id: "a2", type: "write_text", text: "Bad https://evil.example.com link", style: "body" },
      ],
    });

    expect(stepEv?.kind).toBe("step");
    if (stepEv?.kind === "step") {
      expect(stepEv.step.canvas_actions).toHaveLength(1);
      expect(stepEv.step.canvas_actions[0]?.id).toBe("a1");
    }
  });

  it("enforces Banglish rules (Bangla script required, romanized Bangla rejected)", () => {
    const guard = new StepGuard({
      mode: "topic_explainer",
      language: "banglish",
      sourceKind: "prompt",
      illustrations: false,
      teacherNotes: { ...baseNotes, source_pages_used: [] },
    });

    guard.acceptRaw({ t: "slide", id: "s1", title: "গতি", source_pages: [] });

    const bad = guard.acceptRaw({
      t: "step",
      slide_id: "s1",
      id: "s1_t1",
      speech_text: "Ekhane amra velocity calculate korbo.",
      canvas_actions: [],
    });
    expect(bad).toBeNull();
    expect(guard.diagnosticSummary()).toContain("language_ratio_mismatch");

    const good = guard.acceptRaw({
      t: "step",
      slide_id: "s1",
      id: "s1_t2",
      speech_text: "এখানে আমরা velocity এবং acceleration এর সম্পর্ক দেখবো।",
      canvas_actions: [],
    });
    expect(good?.kind).toBe("step");
  });

  it("drops duplicate step IDs during mid-stream continuation", () => {
    const guard = new StepGuard({
      mode: "topic_explainer",
      language: "en",
      sourceKind: "prompt",
      illustrations: false,
      teacherNotes: { ...baseNotes, source_pages_used: [] },
    });

    guard.acceptRaw({ t: "slide", id: "s1", title: "Step 1", source_pages: [] });
    expect(
      guard.acceptRaw({
        t: "step",
        slide_id: "s1",
        id: "s1_t1",
        speech_text: "First pass step.",
        canvas_actions: [],
      })?.kind,
    ).toBe("step");

    expect(
      guard.acceptRaw({
        t: "step",
        slide_id: "s1",
        id: "s1_t1",
        speech_text: "Duplicate step after failover.",
        canvas_actions: [],
      }),
    ).toBeNull();
  });
});

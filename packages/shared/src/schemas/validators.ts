// ---- Path: /packages/shared/src/schemas/validators.ts ----
import { z } from "zod";
import type { CanvasAction } from "./canvas-actions";

/** Commands that can read files, define macros, inject HTML/links, or change catcodes. */
export const LATEX_DENY =
  /\\(?:href|url|includegraphics|input|include|write|immediate|csname|def|gdef|edef|xdef|let|newcommand|renewcommand|providecommand|catcode|html[A-Za-z]*)(?![A-Za-z])/;

const EXPR_CHARS = /^[0-9A-Za-z+\-*/^().,\s_]+$/;
const ALLOWED_IDENTS = new Set([
  "x", "pi", "e", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "exp", "log", "sqrt", "abs",
]);

export function isSafeExpr(expr: string): boolean {
  if (!EXPR_CHARS.test(expr)) return false;
  const idents = expr.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  return idents.every((i) => ALLOWED_IDENTS.has(i));
}

type Path = (string | number)[];

export function checkActionSemantics(a: CanvasAction, ctx: z.RefinementCtx, path: Path): void {
  const issue = (message: string, extra: Path = []) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message, path: [...path, ...extra] });

  switch (a.type) {
    case "render_latex":
      if (LATEX_DENY.test(a.latex)) issue("latex contains a disallowed command", ["latex"]);
      break;

    case "plot_function":
      if (a.x_domain.min >= a.x_domain.max) issue("x_domain.min must be < max", ["x_domain"]);
      if (a.y_domain && a.y_domain.min >= a.y_domain.max) issue("y_domain.min must be < max", ["y_domain"]);
      a.functions.forEach((f, i) => {
        if (!isSafeExpr(f.expr)) issue("expression uses disallowed characters or identifiers", ["functions", i, "expr"]);
      });
      break;

    case "draw_vector_diagram": {
      if (a.space.x_range.min >= a.space.x_range.max || a.space.y_range.min >= a.space.y_range.max)
        issue("range min must be < max", ["space"]);
      const ids = new Set<string>();
      a.vectors.forEach((v, i) => {
        if (ids.has(v.id)) issue("duplicate vector id", ["vectors", i, "id"]);
        ids.add(v.id);
        if (v.from.x === v.to.x && v.from.y === v.to.y) issue("zero-length vector", ["vectors", i]);
      });
      a.angles.forEach((g, i) =>
        g.between.forEach((vid, j) => {
          if (!ids.has(vid)) issue("angle references unknown vector", ["angles", i, "between", j]);
        }),
      );
      break;
    }

    case "draw_timeline": {
      const ids = new Set<string>();
      a.events.forEach((e, i) => {
        if (ids.has(e.id)) issue("duplicate event id", ["events", i, "id"]);
        ids.add(e.id);
      });
      break;
    }

    case "draw_flowchart": {
      const ids = new Set<string>();
      a.nodes.forEach((n, i) => {
        if (ids.has(n.id)) issue("duplicate node id", ["nodes", i, "id"]);
        ids.add(n.id);
      });
      a.edges.forEach((e, i) => {
        if (!ids.has(e.from)) issue("edge.from references unknown node", ["edges", i, "from"]);
        if (!ids.has(e.to)) issue("edge.to references unknown node", ["edges", i, "to"]);
      });
      break;
    }

    case "check_for_understanding":
      if (a.response_kind === "choice" && !a.choices) issue("choices required when response_kind is 'choice'", ["choices"]);
      if (a.response_kind !== "choice" && a.choices) issue("choices only allowed when response_kind is 'choice'", ["choices"]);
      break;

    case "diagnostic_quiz": {
      const qids = new Set<string>();
      a.questions.forEach((q, i) => {
        if (qids.has(q.id)) issue("duplicate question id", ["questions", i, "id"]);
        qids.add(q.id);
        const cids = new Set(q.choices.map((c) => c.id));
        if (cids.size !== q.choices.length) issue("duplicate choice id", ["questions", i, "choices"]);
        if (!cids.has(q.correct_choice_id)) issue("correct_choice_id is not among choices", ["questions", i, "correct_choice_id"]);
      });
      break;
    }

    case "draw_fraction_model": {
      const ids = new Set<string>();
      a.models.forEach((m, i) => {
        if (ids.has(m.id)) issue("duplicate model id", ["models", i, "id"]);
        ids.add(m.id);
        if (m.numerator > m.denominator) issue("numerator must be <= denominator", ["models", i, "numerator"]);
        if (m.recut_denominator !== undefined) {
          if (m.recut_denominator <= m.denominator || m.recut_denominator % m.denominator !== 0)
            issue("recut_denominator must be a larger multiple of denominator", ["models", i, "recut_denominator"]);
        }
      });
      break;
    }

    case "draw_geometry": {
      if (a.space.x_range.min >= a.space.x_range.max || a.space.y_range.min >= a.space.y_range.max)
        issue("range min must be < max", ["space"]);
      const pts = new Map<string, { x: number; y: number }>();
      a.points.forEach((p, i) => {
        if (pts.has(p.id)) issue("duplicate point id", ["points", i, "id"]);
        pts.set(p.id, p.pos);
      });
      const segIds = new Set<string>();
      a.segments.forEach((s, i) => {
        if (segIds.has(s.id)) issue("duplicate segment id", ["segments", i, "id"]);
        segIds.add(s.id);
        const from = pts.get(s.from);
        const to = pts.get(s.to);
        if (!from) issue("segment.from references unknown point", ["segments", i, "from"]);
        if (!to) issue("segment.to references unknown point", ["segments", i, "to"]);
        if (from && to && from.x === to.x && from.y === to.y) issue("zero-length segment", ["segments", i]);
      });
      a.right_angles.forEach((r, i) => {
        if (!pts.has(r.at)) issue("right_angle.at references unknown point", ["right_angles", i, "at"]);
        r.between.forEach((pid, j) => {
          if (!pts.has(pid)) issue("right_angle references unknown point", ["right_angles", i, "between", j]);
        });
      });
      break;
    }

    default:
      break;
  }
}

export function checkStep(
  step: { canvas_actions: CanvasAction[]; wait_for_student: boolean },
  ctx: z.RefinementCtx,
): void {
  const ids = new Set<string>();
  step.canvas_actions.forEach((a, i) => {
    if (ids.has(a.id))
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "duplicate action id in step", path: ["canvas_actions", i, "id"] });
    ids.add(a.id);
    checkActionSemantics(a, ctx, ["canvas_actions", i]);
  });

  const blockingIdx = step.canvas_actions.findIndex(
    (a) => a.type === "check_for_understanding" || a.type === "diagnostic_quiz",
  );
  const blocking = blockingIdx !== -1;
  if (blocking !== step.wait_for_student)
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "wait_for_student must be true iff the step contains check_for_understanding or diagnostic_quiz",
      path: ["wait_for_student"],
    });
  if (blocking && blockingIdx !== step.canvas_actions.length - 1)
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "a blocking action must be the last action in its step",
      path: ["canvas_actions", blockingIdx],
    });
}

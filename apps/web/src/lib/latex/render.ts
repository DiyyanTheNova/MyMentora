// ---- Path: apps/web/src/lib/latex/render.ts ----
import katex from "katex";
import { LATEX_DENY } from "@tutor/shared";

export type LatexResult = { ok: true; html: string } | { ok: false; reason: "denied" | "too_long" | "error" };

const MAX_LATEX = 600;
const UNSAFE_OUTPUT = /<(?:script|iframe|object|embed|a)[\s>]/i;

/**
 * S-34: the ONLY function that turns model text into HTML. Layers: semantic deny-list (LATEX_DENY),
 * KaTeX with trust:false + expansion/size caps, and an output sanity check. On any failure the caller
 * shows the source as a plain text node.
 */
export function renderLatexSafe(latex: string, display: boolean): LatexResult {
  if (latex.length > MAX_LATEX) return { ok: false, reason: "too_long" };
  if (LATEX_DENY.test(latex)) return { ok: false, reason: "denied" };
  try {
    const html = katex.renderToString(latex, {
      displayMode: display,
      trust: false,
      strict: "warn",
      throwOnError: true,
      maxExpand: 1000,
      maxSize: 20,
      output: "htmlAndMathml",
    });
    if (UNSAFE_OUTPUT.test(html)) return { ok: false, reason: "error" };
    return { ok: true, html };
  } catch {
    return { ok: false, reason: "error" };
  }
}

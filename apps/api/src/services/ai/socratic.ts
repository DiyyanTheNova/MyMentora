// ---- Path: /apps/api/src/services/ai/socratic.ts ----
import type { CanvasAction, Step, TeacherNotes } from "@tutor/shared";

type LeakCheckAction = {
  [K in CanvasAction["type"]]: Omit<Extract<CanvasAction, { type: K }>, "at"> & { at?: number };
}[CanvasAction["type"]];

const BANGLA_DIGIT_MAP: Record<string, string> = {
  "০": "0",
  "১": "1",
  "২": "2",
  "৩": "3",
  "৪": "4",
  "৫": "5",
  "৬": "6",
  "৭": "7",
  "৮": "8",
  "৯": "9",
};

/**
 * §4.7 normalization:
 * NFKC, strip whitespace, unify Bangla/ASCII digits, unify minus variants (−/–/— -> -),
 * convert full-width ASCII forms, and lowercase.
 */
export function normalizeForLeakCheck(input: string): string {
  const nfkc = input.normalize("NFKC");
  let out = "";
  for (const ch of nfkc) {
    if (/\s/.test(ch)) continue;
    const mappedDigit = BANGLA_DIGIT_MAP[ch];
    if (mappedDigit !== undefined) {
      out += mappedDigit;
      continue;
    }
    if (ch === "−" || ch === "–" || ch === "—") {
      out += "-";
      continue;
    }
    out += ch.toLowerCase();
  }
  return out;
}

/**
 * Checks whether `candidateText` leaks `finalAnswer` after §4.7 normalization.
 * Uses boundary awareness for short numeric/single-char answers (e.g. "7" does not match "17").
 */
export function containsFinalAnswer(candidateText: string, finalAnswer: string): boolean {
  const normAnswer = normalizeForLeakCheck(finalAnswer);
  if (!normAnswer) return false;

  const normText = normalizeForLeakCheck(candidateText);
  if (!normText) return false;

  if (/^-?[0-9]+(?:\.[0-9]+)?$/.test(normAnswer)) {
    const escaped = normAnswer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const boundaryRe = new RegExp(`(?:^|[^0-9.])${escaped}(?:$|[^0-9.])`);
    return boundaryRe.test(normText);
  }

  if (normAnswer.length <= 3 && /^[a-z]+$/.test(normAnswer)) {
    const escaped = normAnswer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const boundaryRe = new RegExp(`(?:^|[^a-z])${escaped}(?:$|[^a-z])`);
    return boundaryRe.test(normText);
  }

  return normText.includes(normAnswer);
}

export function stepLeaksFinalAnswer(
  step: { speech_text: Step["speech_text"]; tts_text?: Step["tts_text"]; canvas_actions: readonly LeakCheckAction[] },
  finalAnswer: string,
): boolean {
  if (containsFinalAnswer(step.speech_text, finalAnswer)) return true;
  if (step.tts_text && containsFinalAnswer(step.tts_text, finalAnswer)) return true;

  for (const action of step.canvas_actions) {
    switch (action.type) {
      case "write_text":
        if (containsFinalAnswer(action.text, finalAnswer)) return true;
        break;
      case "render_latex":
        if (containsFinalAnswer(action.latex, finalAnswer)) return true;
        if (action.caption && containsFinalAnswer(action.caption, finalAnswer)) return true;
        break;
      case "annotate_target":
        if (action.note && containsFinalAnswer(action.note, finalAnswer)) return true;
        break;
      case "plot_function":
        for (const pt of action.points) {
          if (pt.label && containsFinalAnswer(pt.label, finalAnswer)) return true;
        }
        break;
      default:
        break;
    }
  }
  return false;
}

/**
 * §4.7: Ensures `board_summary` in socratic_helper mode never leaks `final_answer`
 * because `board_summary` is included in Q&A context.
 */
export function sanitizeSocraticTeacherNotes(notes: TeacherNotes): TeacherNotes {
  const finalAnswer = notes.worked_solution.final_answer;
  if (!containsFinalAnswer(notes.board_summary, finalAnswer)) {
    return notes;
  }
  return {
    ...notes,
    board_summary: notes.core_objective.slice(0, 280),
  };
}

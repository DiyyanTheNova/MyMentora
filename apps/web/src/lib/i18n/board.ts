// ---- Path: apps/web/src/lib/i18n/board.ts ----
// Board + lesson-frame strings. Merge into en.ts when convenient (D10: English only in v1).
export const BOARD_STRINGS = {
  "board.empty": "Your tutor is about to start writing…",
  "board.trap": "Exam trap",
  "board.answer": "Answer",
  "plot.invalid": "This graph could not be drawn.",
  "check.label": "Check yourself",
  "check.placeholder": "Type your thinking…",
  "check.submit": "Send",
  "check.confirm": "I've got it",
  "check.noted": "Noted. Your tutor will look at this next.",
  "quiz.label": "Quick check",
  "quiz.correct": "Correct",
  "quiz.incorrect": "Not quite",
  "quiz.score": "You got {n} of {total} right.",
  "lesson.slide": "Slide {n} of {total}",
  "lesson.preview": "Preview lesson",
  "nav.label": "Lesson slides",
  "top.leave": "Leave lesson",
  "top.speed": "Speech speed",
  "caption.label": "Tutor captions",
  "dock.back": "Previous step",
  "dock.next": "Next step",
  "dock.play": "Play",
  "dock.pause": "Pause",
  "dock.raise": "Raise hand",
  "dock.raiseSoon": "Raise Hand arrives with live answers in the next module.",
  "mode.topic_explainer": "Explainer",
  "mode.socratic_helper": "Socratic helper",
  "mode.exam_prep": "Exam prep",
} as const;

export type BoardStringKey = keyof typeof BOARD_STRINGS;

export function fillTemplate(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (_m, k: string) => String(Object.prototype.hasOwnProperty.call(vars, k) ? vars[k] : ""));
}

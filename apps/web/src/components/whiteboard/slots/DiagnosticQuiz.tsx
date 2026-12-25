// ---- Path: apps/web/src/components/whiteboard/slots/DiagnosticQuiz.tsx ----
"use client";
import { useState } from "react";
import { TOKENS } from "@tutor/shared";
import { playUiSound } from "../../../lib/audio/ui-sounds";
import type { ActionOf } from "../../../lib/layout/action-types";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";
import { useLocale } from "../../../lib/i18n/LocaleProvider";
import { CitationChip } from "./CitationChip";

/** The public protocol carries correct_choice_id and explanation by design, so feedback is instant and local. */
export function DiagnosticQuiz({
  action,
  onOpenPage,
}: {
  action: ActionOf<"diagnostic_quiz">;
  onOpenPage?: ((page: number) => void) | undefined;
}) {
  const { t } = useLocale();
  const [answers, setAnswers] = useState<ReadonlyMap<string, string>>(new Map());
  const correct = action.questions.filter((q) => answers.get(q.id) === q.correct_choice_id).length;
  const finished = answers.size === action.questions.length;
  return (
    <section className="rounded-2xl border p-4" style={{ borderColor: TOKENS.border, background: TOKENS.card, fontFamily: FONT_UI }}>
      <p className="mb-1 text-xs font-bold uppercase tracking-wider" style={{ color: TOKENS.inkMuted }}>
        {t("quiz.label")}
      </p>
      {action.intro ? (
        <p className="mb-3 text-lg" style={{ color: TOKENS.ink, fontFamily: FONT_HAND }}>
          {action.intro}
        </p>
      ) : null}
      <div className="flex flex-col gap-5">
        {action.questions.map((q, qi) => {
          const chosen = answers.get(q.id);
          return (
            <div key={q.id}>
              <p className="mb-2 text-base font-semibold" style={{ color: TOKENS.ink }}>
                {`${qi + 1}. ${q.prompt}`}
              </p>
              <div role="radiogroup" aria-label={q.prompt} className="flex flex-col gap-2">
                {q.choices.map((c) => {
                  const isChosen = chosen === c.id;
                  const isRight = chosen !== undefined && c.id === q.correct_choice_id;
                  const isWrong = isChosen && c.id !== q.correct_choice_id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={isChosen}
                      disabled={chosen !== undefined}
                      onClick={() => {
                        setAnswers((prev) => new Map(prev).set(q.id, c.id));
                        if (c.id === q.correct_choice_id) {
                          playUiSound("chime", { fromUserGesture: true });
                        } else {
                          playUiSound("click", { fromUserGesture: true });
                        }
                      }}
                      className="min-h-11 rounded-xl border px-3 text-left text-base outline-current focus-visible:outline-2 focus-visible:outline-offset-2"
                      style={{
                        borderColor: isRight ? TOKENS.emerald : isWrong ? TOKENS.coral : TOKENS.border,
                        background: isRight ? "rgba(30,142,90,0.1)" : isWrong ? "rgba(217,83,79,0.1)" : TOKENS.paper,
                        color: TOKENS.ink,
                      }}
                    >
                      <span className="mr-2 font-bold uppercase">{c.id}</span>
                      {c.text}
                    </button>
                  );
                })}
              </div>
              {chosen !== undefined ? (
                <div role="status" className="mt-2 text-sm" style={{ color: TOKENS.ink }}>
                  <strong style={{ color: chosen === q.correct_choice_id ? TOKENS.emerald : TOKENS.coral }}>
                    {chosen === q.correct_choice_id ? t("quiz.correct") : t("quiz.incorrect")}.
                  </strong>{" "}
                  {q.explanation}
                  {q.trap_tag ? (
                    <span className="ml-2 rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: "rgba(217,83,79,0.1)", color: TOKENS.coral }}>
                      {q.trap_tag}
                    </span>
                  ) : null}
                  {q.source_page ? (
                    <span className="ml-2 inline-block align-middle">
                      <CitationChip page={q.source_page} onOpen={onOpenPage} />
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {finished ? (
        <p role="status" className="mt-4 text-base font-semibold" style={{ color: TOKENS.emerald }}>
          {t("quiz.score", { n: correct, total: action.questions.length })}
        </p>
      ) : null}
    </section>
  );
}

// ---- Path: apps/web/src/components/whiteboard/slots/CheckForUnderstanding.tsx ----
"use client";
import { useState } from "react";
import { TOKENS } from "@tutor/shared";
import type { ActionOf } from "../../../lib/layout/action-types";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";
import { useLocale } from "../../../lib/i18n/LocaleProvider";

const btn =
  "min-h-11 rounded-xl border px-4 py-2 text-left text-base font-medium transition-colors outline-current focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-65";

/** No answer key here (D7): grading is server-side. The component collects the student's reply and dispatches to Tutor Q&A. */
export function CheckForUnderstanding({
  action,
  onAnswer,
}: {
  action: ActionOf<"check_for_understanding">;
  onAnswer?: ((actionId: string, value: string) => void) | undefined;
}) {
  const { t } = useLocale();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = (value: string) => {
    if (done) return;
    setDone(true);
    onAnswer?.(action.id, value);
  };

  return (
    <section
      className="rounded-2xl border p-4"
      style={{ borderColor: TOKENS.border, background: TOKENS.card, fontFamily: FONT_UI }}
    >
      <p className="mb-1 text-xs font-bold uppercase tracking-wider" style={{ color: TOKENS.inkMuted }}>
        {t("check.label")}
      </p>
      <p className="mb-3 text-lg leading-snug" style={{ color: TOKENS.ink, fontFamily: FONT_HAND }}>
        {action.prompt}
      </p>
      {action.response_kind === "choice" && action.choices ? (
        <div role="radiogroup" aria-label={action.prompt} className="flex flex-col gap-2">
          {action.choices.map((c) => {
            const isSelected = picked === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={done}
                onClick={() => {
                  setPicked(c.id);
                  submit(`${c.id.toUpperCase()}: ${c.text}`);
                }}
                className={btn}
                style={{
                  borderColor: isSelected ? TOKENS.ink : TOKENS.border,
                  background: isSelected ? TOKENS.marker : TOKENS.paper,
                  color: TOKENS.ink,
                }}
              >
                <span className="mr-2 font-bold uppercase">{c.id}.</span>
                {c.text}
              </button>
            );
          })}
        </div>
      ) : null}
      {action.response_kind === "free_text" ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={done}
            rows={3}
            maxLength={800}
            aria-label={action.prompt}
            placeholder={t("check.placeholder")}
            className="w-full resize-y rounded-xl border p-3 text-base outline-current focus-visible:outline-2"
            style={{ borderColor: TOKENS.border, background: TOKENS.paper, color: TOKENS.ink }}
          />
          <button
            type="button"
            disabled={done || text.trim().length === 0}
            onClick={() => submit(text.trim())}
            className={`${btn} self-end text-center`}
            style={{ borderColor: TOKENS.ink, background: TOKENS.ink, color: TOKENS.paper }}
          >
            {t("check.submit")}
          </button>
        </div>
      ) : null}
      {action.response_kind === "confirm" ? (
        <button
          type="button"
          disabled={done}
          onClick={() => submit("confirm")}
          className={`${btn} text-center`}
          style={{ borderColor: TOKENS.ink, background: TOKENS.ink, color: TOKENS.paper }}
        >
          {t("check.confirm")}
        </button>
      ) : null}
      {done ? (
        <p role="status" className="mt-3 text-sm font-medium" style={{ color: TOKENS.emerald }}>
          {action.response_kind === "choice" ? t("check.selected") : t("check.noted")}
        </p>
      ) : null}
    </section>
  );
}

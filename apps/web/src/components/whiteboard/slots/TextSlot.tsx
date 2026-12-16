// ---- Path: apps/web/src/components/whiteboard/slots/TextSlot.tsx ----
"use client";
import type { CSSProperties } from "react";
import { STYLE_INK, TOKENS } from "@tutor/shared";
import type { ActionOf } from "../../../lib/layout/action-types";
import { FONT_DISPLAY, FONT_HAND, FONT_UI } from "../../../lib/board-style";
import { useLocale } from "../../../lib/i18n/LocaleProvider";

type Style = ActionOf<"write_text">["style"];

const SIZE: Record<Style, string> = {
  heading: "text-xl font-semibold leading-snug sm:text-2xl",
  body: "text-base leading-relaxed",
  handwritten_note: "text-lg leading-snug",
  problem_setup: "text-base font-medium leading-relaxed",
  exam_trap: "text-base leading-relaxed",
  final_answer: "text-lg font-semibold leading-snug",
};

/** AI text is only ever a React text node (S-34). Colour comes from STYLE_INK (D9). */
export function TextSlot({ action }: { action: ActionOf<"write_text"> }) {
  const { t } = useLocale();
  const color = STYLE_INK[action.style];
  const font = action.style === "heading" ? FONT_DISPLAY : action.style === "handwritten_note" ? FONT_HAND : FONT_UI;
  const box: CSSProperties = { color, fontFamily: font };
  const accent = action.style === "problem_setup" || action.style === "exam_trap" || action.style === "final_answer";
  if (accent) {
    box.borderLeft = `4px solid ${color}`;
    box.paddingLeft = 12;
  }
  if (action.style === "exam_trap") {
    box.background = "rgba(217, 83, 79, 0.06)";
    box.padding = "8px 12px";
    box.borderRadius = "0 8px 8px 0";
  }
  if (action.style === "final_answer") {
    box.background = "rgba(30, 142, 90, 0.07)";
    box.padding = "8px 12px";
    box.borderRadius = "0 8px 8px 0";
  }
  const label =
    action.style === "exam_trap" ? t("board.trap") : action.style === "final_answer" ? t("board.answer") : null;
  const markerStyle: CSSProperties | undefined = action.highlight
    ? { background: `linear-gradient(transparent 55%, ${TOKENS.marker} 55%)` }
    : undefined;
  const Tag = action.style === "heading" ? "h3" : "p";
  return (
    <div style={box}>
      {label ? (
        <span className="mb-0.5 block text-xs font-bold uppercase tracking-wider" style={{ fontFamily: FONT_UI }}>
          {label}
        </span>
      ) : null}
      <Tag className={SIZE[action.style]} style={{ margin: 0 }}>
        <span className="box-decoration-clone" style={markerStyle}>
          {action.text}
        </span>
      </Tag>
    </div>
  );
}

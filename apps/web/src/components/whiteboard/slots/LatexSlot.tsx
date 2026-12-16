// ---- Path: apps/web/src/components/whiteboard/slots/LatexSlot.tsx ----
import type { CSSProperties } from "react";
import { STYLE_INK, TOKENS } from "@tutor/shared";
import type { ActionOf } from "../../../lib/layout/action-types";
import { FONT_HAND, FONT_UI } from "../../../lib/board-style";
import { renderLatexSafe } from "../../../lib/latex/render";

/* S-34 / L-01: the ONLY file in apps/web allowed to use the raw-HTML React prop. The HTML comes exclusively
   from renderLatexSafe (LATEX_DENY + KaTeX trust:false + output check). */
export function LatexSlot({ action }: { action: ActionOf<"render_latex"> }) {
  const result = renderLatexSafe(action.latex, action.display);
  const color = STYLE_INK[action.style];
  const wrap: CSSProperties = { color };
  if (action.style === "final_answer") {
    wrap.background = "rgba(30, 142, 90, 0.07)";
    wrap.borderLeft = `4px solid ${TOKENS.emerald}`;
    wrap.padding = "8px 12px";
    wrap.borderRadius = "0 8px 8px 0";
  } else if (action.style === "problem_setup") {
    wrap.borderLeft = `4px solid ${TOKENS.coral}`;
    wrap.paddingLeft = 12;
  }
  const marker: CSSProperties | undefined = action.highlight
    ? { background: `linear-gradient(transparent 55%, ${TOKENS.marker} 55%)` }
    : undefined;
  return (
    <figure style={{ margin: 0, ...wrap }}>
      <div className="overflow-x-auto overflow-y-hidden py-1" style={{ textAlign: action.display ? "center" : "left" }}>
        {result.ok ? (
          <span className="box-decoration-clone" style={marker} dangerouslySetInnerHTML={{ __html: result.html }} />
        ) : (
          <code className="text-sm" style={{ fontFamily: "ui-monospace, monospace", color: TOKENS.inkMuted }}>
            {action.latex}
          </code>
        )}
      </div>
      {action.caption ? (
        <figcaption className="mt-1 text-center text-sm" style={{ fontFamily: FONT_HAND, color: TOKENS.inkMuted }}>
          {action.caption}
        </figcaption>
      ) : null}
      <span className="sr-only" style={{ fontFamily: FONT_UI }} />
    </figure>
  );
}

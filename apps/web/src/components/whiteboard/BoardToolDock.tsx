// ---- Path: apps/web/src/components/whiteboard/BoardToolDock.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import {
  CircleDot,
  Eraser,
  Hand,
  Highlighter,
  MousePointer2,
  PenTool,
  Redo2,
  Trash2,
  Undo2,
} from "lucide-react";
import { useLocale } from "../../lib/i18n/LocaleProvider";

export type BoardTool = "select" | "hand" | "pen" | "highlighter" | "eraser";
export type InkColor = typeof TOKENS.ink | typeof TOKENS.coral | typeof TOKENS.emerald;

export type BoardToolDockProps = {
  open: boolean;
  tool: BoardTool;
  onTool: (t: BoardTool) => void;
  ink: InkColor;
  onInk: (c: InkColor) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClearInk: () => void;
  onCircleAsk: () => void;
};

const INKS: { color: InkColor; label: string }[] = [
  { color: TOKENS.ink, label: "Charcoal" },
  { color: TOKENS.coral, label: "Coral" },
  { color: TOKENS.emerald, label: "Emerald" },
];

export function BoardToolDock({
  open,
  tool,
  onTool,
  ink,
  onInk,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onClearInk,
  onCircleAsk,
}: BoardToolDockProps) {
  const { t } = useLocale();
  if (!open) return null;

  const btn =
    "inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-colors disabled:opacity-35";

  return (
    <div
      data-capture-skip=""
      className="no-print pointer-events-auto absolute left-4 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-1 rounded-full px-1.5 py-2 shadow-lg"
      style={{ background: TOKENS.card, border: `1px solid ${TOKENS.border}` }}
      role="toolbar"
      aria-label="Whiteboard tools"
    >
      <button
        type="button"
        onClick={() => onTool("select")}
        className={btn}
        style={{
          background: tool === "select" ? TOKENS.ink : "transparent",
          color: tool === "select" ? TOKENS.paper : TOKENS.ink,
        }}
        title={`${t("board.tool.select")} (V)`}
        aria-label={t("board.tool.select")}
        aria-pressed={tool === "select"}
      >
        <MousePointer2 className="size-4" aria-hidden />
      </button>

      <button
        type="button"
        onClick={() => onTool("hand")}
        className={btn}
        style={{
          background: tool === "hand" ? TOKENS.ink : "transparent",
          color: tool === "hand" ? TOKENS.paper : TOKENS.ink,
        }}
        title={`${t("board.tool.hand")} (H)`}
        aria-label={t("board.tool.hand")}
        aria-pressed={tool === "hand"}
      >
        <Hand className="size-4" aria-hidden />
      </button>

      <div className="my-0.5 h-px w-5 bg-ink/15" aria-hidden />

      <button
        type="button"
        onClick={() => onTool("pen")}
        className={btn}
        style={{
          background: tool === "pen" ? TOKENS.ink : "transparent",
          color: tool === "pen" ? TOKENS.paper : TOKENS.ink,
        }}
        title={`${t("board.tool.pen")} (P)`}
        aria-label={t("board.tool.pen")}
        aria-pressed={tool === "pen"}
      >
        <PenTool className="size-4" aria-hidden />
      </button>

      {tool === "pen" && (
        <div className="flex flex-col items-center gap-1.5 py-1" role="group" aria-label="Pen ink">
          {INKS.map((item) => (
            <button
              key={item.color}
              type="button"
              onClick={() => onInk(item.color)}
              aria-label={item.label}
              aria-pressed={ink === item.color}
              className="h-4 w-4 rounded-full border transition-transform"
              style={{
                background: item.color,
                borderColor: ink === item.color ? TOKENS.ink : TOKENS.border,
                transform: ink === item.color ? "scale(1.2)" : "scale(1)",
              }}
            />
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => onTool("highlighter")}
        className={btn}
        style={{
          background: tool === "highlighter" ? TOKENS.marker : "transparent",
          color: TOKENS.ink,
        }}
        title={`${t("board.tool.highlighter")} (M)`}
        aria-label={t("board.tool.highlighter")}
        aria-pressed={tool === "highlighter"}
      >
        <Highlighter className="size-4" aria-hidden />
      </button>

      <button
        type="button"
        onClick={() => onTool("eraser")}
        className={btn}
        style={{
          background: tool === "eraser" ? TOKENS.ink : "transparent",
          color: tool === "eraser" ? TOKENS.paper : TOKENS.ink,
        }}
        title={`${t("board.tool.eraser")} (E)`}
        aria-label={t("board.tool.eraser")}
        aria-pressed={tool === "eraser"}
      >
        <Eraser className="size-4" aria-hidden />
      </button>

      <button
        type="button"
        onClick={onUndo}
        disabled={!canUndo}
        className={btn}
        style={{ color: TOKENS.ink }}
        title={`${t("board.tool.undo")} (Ctrl+Z)`}
        aria-label={t("board.tool.undo")}
      >
        <Undo2 className="size-4" aria-hidden />
      </button>

      <button
        type="button"
        onClick={onRedo}
        disabled={!canRedo}
        className={btn}
        style={{ color: TOKENS.ink }}
        title={`${t("board.tool.redo")} (Ctrl+Y)`}
        aria-label={t("board.tool.redo")}
      >
        <Redo2 className="size-4" aria-hidden />
      </button>

      <button
        type="button"
        onClick={onClearInk}
        disabled={!canUndo}
        className={btn}
        style={{ color: TOKENS.coral }}
        title={t("board.tool.clearInk")}
        aria-label={t("board.tool.clearInk")}
      >
        <Trash2 className="size-4" aria-hidden />
      </button>

      <div className="my-0.5 h-px w-5 bg-ink/15" aria-hidden />

      <button
        type="button"
        onClick={onCircleAsk}
        className={btn}
        style={{ background: TOKENS.paper, color: TOKENS.coral, border: `1px solid ${TOKENS.border}` }}
        title={`${t("board.tool.circleAsk")} (C)`}
        aria-label={t("board.tool.circleAsk")}
      >
        <CircleDot className="size-4" aria-hidden />
      </button>
    </div>
  );
}

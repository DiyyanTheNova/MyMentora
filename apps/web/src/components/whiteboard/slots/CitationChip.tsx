// ---- Path: apps/web/src/components/whiteboard/slots/CitationChip.tsx ----
import { BookOpen } from "lucide-react";
import { TOKENS } from "@tutor/shared";
import type { ActionOf } from "../../../lib/layout/action-types";
import { FONT_UI } from "../../../lib/board-style";

export function CitationChip({ page, snippet, onOpen }: { page: number; snippet?: string | undefined; onOpen?: ((page: number) => void) | undefined }) {
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => onOpen?.(page)}
        disabled={!onOpen}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium outline-current focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default"
        style={{ borderColor: TOKENS.border, background: TOKENS.card, color: TOKENS.ink, fontFamily: FONT_UI }}
      >
        <BookOpen size={14} aria-hidden />
        <span>{`[PDF p. ${page}]`}</span>
      </button>
      {snippet ? (
        <span className="text-xs" style={{ color: TOKENS.inkMuted, fontFamily: FONT_UI }}>
          {snippet}
        </span>
      ) : null}
    </span>
  );
}

export function CitationRow({ actions, onOpenPage }: { actions: ReadonlyArray<ActionOf<"source_citation">>; onOpenPage?: ((page: number) => void) | undefined }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      {actions.map((a) => (
        <CitationChip key={a.id} page={a.page} snippet={a.snippet} onOpen={onOpenPage} />
      ))}
    </div>
  );
}

// ---- Path: apps/web/src/components/controls/ActionBar.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { usePlayer } from "../player/PlayerProvider";
import { RaiseHandButton } from "./RaiseHandButton";
import { VoiceCommandBadge } from "./VoiceCommandBadge";

/** Compact mobile bottom control bar (Desktop puts these cleanly inside the unified Claude composer + TutorStatus header). */
export function ActionBar({ compact = false }: { compact?: boolean }) {
  const { ctx, actions } = usePlayer();
  return (
    <div
      className="flex items-center justify-between gap-2.5 px-4 py-3"
      style={{
        background: TOKENS.card,
        borderTop: `1px solid ${TOKENS.border}`,
        paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <VoiceCommandBadge />
      <RaiseHandButton state={ctx.state} onRaise={actions.raiseHand} compact={compact} />
    </div>
  );
}

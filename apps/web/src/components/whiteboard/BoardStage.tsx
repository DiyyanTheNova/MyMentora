// ---- Path: apps/web/src/components/whiteboard/BoardStage.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import Link from "next/link";
import { mapApiError } from "../../lib/errors/map-api-error";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { CircleAskOverlay } from "../overlay/CircleAskOverlay";
import { usePlayer } from "../player/PlayerProvider";
import { InfiniteBoard } from "./InfiniteBoard";
import { SubViewSheet } from "./SubViewSheet";

function Placeholder() {
  const { stream } = usePlayer();
  const { locale, t } = useLocale();
  if (stream.status === "error") {
    const errMsg = mapApiError(stream.errorObj ?? stream.errorKey ?? "error.generation_failed", locale).message;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center" role="alert">
        <p className="max-w-md text-sm font-medium" style={{ color: TOKENS.coral }}>
          {errMsg}
        </p>
        <Link
          href="/new"
          className="rounded-full px-5 py-2 text-xs font-semibold text-white transition hover:opacity-90"
          style={{ background: TOKENS.ink }}
        >
          {t("nav.newPage")}
        </Link>
      </div>
    );
  }
  const text = stream.phase ? t(`phase.${stream.phase.phase}`) : t("player.loading");
  const pct = Math.round((stream.phase?.progress ?? 0) * 100);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center" role="status">
      <p className="text-sm" style={{ color: TOKENS.inkMuted }}>
        {stream.reconnecting ? t("error.network") : text}
      </p>
      <div className="h-1.5 w-48 overflow-hidden rounded-full" style={{ background: TOKENS.border }}>
        <div className="h-full origin-left rounded-full transition-transform" style={{ background: TOKENS.emerald, transform: `scaleX(${Math.max(0.05, pct / 100)})` }} />
      </div>
    </div>
  );
}

function StartOverlay() {
  const { ctx, actions, stream } = usePlayer();
  const { t } = useLocale();
  const resuming = ctx.pointer.slide_index > 0 || ctx.pointer.step_index > 0;
  const preparing = ctx.startRequested || stream.status === "loading";
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center" style={{ background: "rgba(250,247,242,0.82)" }}>
      <button
        type="button"
        onClick={actions.start}
        disabled={preparing}
        className="rounded-full px-8 py-4 text-lg font-semibold disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ background: TOKENS.ink, color: TOKENS.paper }}
      >
        {preparing ? t("player.preparing") : resuming ? t("player.resume") : t("player.start")}
      </button>
    </div>
  );
}

/** Board + sub-view + pen overlay + start/complete layers. Shared by both shells. */
export function BoardStage({
  boardMode,
  onBoardModeChange,
}: {
  boardMode?: "interactive" | "lecture";
  onBoardModeChange?: (mode: "interactive" | "lecture") => void;
} = {}) {
  const p = usePlayer();
  const { ctx, slide } = p;
  const step = ctx.pointer.step_index;
  const ready = !!slide && slide.steps.length > step;
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden" style={{ background: TOKENS.paper }}>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {p.sub.open ? (
          <SubViewSheet />
        ) : slide && ready ? (
          <InfiniteBoard boardMode={boardMode} onBoardModeChange={onBoardModeChange} />
        ) : (
          <Placeholder />
        )}
        <CircleAskOverlay />
        {ctx.state === "IDLE" && p.stream.status !== "error" && <StartOverlay />}
      </div>
    </div>
  );
}

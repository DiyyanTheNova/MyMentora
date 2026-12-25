// ---- Path: apps/web/src/components/layout/DesktopLessonShell.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { useEffect, useState } from "react";
import { usePlayer } from "../player/PlayerProvider";
import { TextQuestionDrawer } from "../controls/TextQuestionDrawer";
import { CaptionBar } from "../tutor/CaptionBar";
import { ChatLog } from "../tutor/ChatLog";
import { HintLadder } from "../tutor/HintLadder";
import { TutorStatus } from "../tutor/TutorStatus";
import { BoardStage } from "../whiteboard/BoardStage";
import { PdfPageDrawer } from "../whiteboard/PdfPageDrawer";

/** ≥ 1024 px. Airy pure-white infinite canvas with toggleable Interactive Q&A rail. */
export function DesktopLessonShell() {
  const { ctx, qa } = usePlayer();
  const [boardMode, setBoardMode] = useState<"interactive" | "lecture">("lecture");

  useEffect(() => {
    if (qa.panelOpen || ctx.state === "ANSWERING_QA" || ctx.state === "LISTENING_QA") {
      setBoardMode("interactive");
    }
  }, [qa.panelOpen, ctx.state]);

  return (
    <div
      className={`grid h-dvh text-ink ${
        boardMode === "interactive" ? "grid-cols-[minmax(0,1fr)_380px]" : "grid-cols-[minmax(0,1fr)]"
      }`}
      style={{ background: TOKENS.paper }}
    >
      <main className="relative min-h-0 min-w-0 overflow-hidden">
        <BoardStage boardMode={boardMode} onBoardModeChange={setBoardMode} />
      </main>

      {boardMode === "interactive" && (
        <aside
          className="flex min-h-0 flex-col overflow-x-hidden"
          style={{ background: TOKENS.card, borderLeft: `1px solid ${TOKENS.border}` }}
        >
          <TutorStatus />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">
            <CaptionBar />
            <HintLadder />
            <ChatLog />
          </div>
          <TextQuestionDrawer variant="rail" />
        </aside>
      )}
      <PdfPageDrawer />
    </div>
  );
}

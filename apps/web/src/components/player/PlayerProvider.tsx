// ---- Path: apps/web/src/components/player/PlayerProvider.tsx ----
"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useLessonPlayer, type Player } from "../../hooks/useLessonPlayer";

const PlayerContext = createContext<Player | null>(null);

export function PlayerProvider({
  lessonId,
  demoLang,
  demoSample,
  onRipple,
  children,
}: {
  lessonId: string;
  demoLang?: "en" | "bn" | undefined;
  demoSample?: string | undefined;
  onRipple?: ((reason: "lesson_start" | "slide_transition") => void) | undefined;
  children: ReactNode;
}) {
  const player = useLessonPlayer(lessonId, { demoLang, demoSample, onRipple });
  return <PlayerContext.Provider value={player}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): Player {
  const p = useContext(PlayerContext);
  if (!p) throw new Error("usePlayer must be used inside <PlayerProvider>");
  return p;
}

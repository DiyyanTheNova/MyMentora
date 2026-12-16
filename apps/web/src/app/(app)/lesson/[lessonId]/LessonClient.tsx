// ---- Path: apps/web/src/app/(app)/lesson/[lessonId]/LessonClient.tsx ----
"use client";
import { useCallback } from "react";
import { LessonScreen } from "../../../../components/layout/LessonScreen";
import { PlayerProvider } from "../../../../components/player/PlayerProvider";
import { useRipple } from "../../../../components/ripple/WaterRippleProvider";

export function LessonClient({
  lessonId,
  demoLang,
  demoSample,
}: {
  lessonId: string;
  demoLang?: "en" | "bn" | undefined;
  demoSample?: string | undefined;
}) {
  // R-13: purely visual; adapt the argument shape here if your M4 provider's `trigger` differs.
  const { trigger } = useRipple();
  const onRipple = useCallback(
    (reason: "lesson_start" | "slide_transition") => trigger({ x: window.innerWidth / 2, y: window.innerHeight / 2, reason }),
    [trigger],
  );
  return (
    <PlayerProvider lessonId={lessonId} demoLang={demoLang} demoSample={demoSample} onRipple={onRipple}>
      <LessonScreen />
    </PlayerProvider>
  );
}

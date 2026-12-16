// ---- Path: apps/web/src/components/layout/LessonShell.tsx ----
import type { ReactNode } from "react";
import { TOKENS } from "@tutor/shared";

/** Outer notebook frame: dot-grid desk, white card, spiral gutter on ≥ sm. No blur overlays anywhere (R-13). */
export function LessonShell({
  topBar,
  slideNav,
  caption,
  dock,
  children,
}: {
  topBar: ReactNode;
  slideNav: ReactNode;
  caption: ReactNode;
  dock: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className="min-h-dvh w-full sm:px-6 sm:py-6"
      style={{
        backgroundColor: TOKENS.paper,
        backgroundImage: `radial-gradient(circle, ${TOKENS.dotGrid} 1.1px, transparent 1.3px)`,
        backgroundSize: `${TOKENS.dotSpacingPx}px ${TOKENS.dotSpacingPx}px`,
      }}
    >
      <div
        className="relative mx-auto flex h-dvh max-w-[1120px] flex-col overflow-hidden sm:h-[calc(100dvh-3rem)] sm:rounded-3xl sm:border sm:pl-7"
        style={{
          background: TOKENS.card,
          borderColor: TOKENS.border,
          boxShadow: "0 1px 0 rgba(20,23,34,0.04), 0 14px 32px -14px rgba(20,23,34,0.2)",
        }}
      >
        <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 hidden w-7 flex-col items-center justify-evenly sm:flex" style={{ background: TOKENS.paper, borderRight: `1px solid ${TOKENS.border}` }}>
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} className="block h-2.5 w-2.5 rounded-full" style={{ border: `1.5px solid ${TOKENS.inkMuted}`, background: TOKENS.card }} />
          ))}
        </div>
        {topBar}
        {slideNav}
        <main className="relative min-h-0 flex-1">{children}</main>
        {caption}
        {dock}
      </div>
    </div>
  );
}

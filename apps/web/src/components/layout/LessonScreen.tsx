// ---- Path: apps/web/src/components/layout/LessonScreen.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { Loader2, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { deleteLesson } from "../../lib/api-client";
import { getSupabase } from "../../lib/auth-token";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";
import { DesktopLessonShell } from "./DesktopLessonShell";
import { MobileLessonShell } from "./MobileLessonShell";

export function LessonScreen() {
  const router = useRouter();
  const { lessonId, stream } = usePlayer();
  const { t, tr } = useLocale();
  const [deleting, setDeleting] = useState(false);
  // One shell only: the board's #board-capture-root id must stay unique (R-12).
  const desktop = useMediaQuery("(min-width: 1024px)");

  const onDeleteDraft = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteLesson(lessonId);
    } catch {
      await getSupabase().from("lessons").delete().eq("id", lessonId);
    }
    router.push("/notebooks");
  };

  if (stream.status === "error" && stream.slides.length === 0) {
    return (
      <main
        className="dot-grid flex h-dvh flex-col items-center justify-center p-6 text-center"
        style={{ background: TOKENS.paper, color: TOKENS.ink }}
      >
        <div className="w-full max-w-md rounded-2xl border-[1.5px] border-ink bg-card p-6 shadow-sm">
          <p role="alert" className="text-base font-semibold text-ink">
            {tr(stream.errorKey ?? "error.generic")}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {stream.canRetry && (
              <button
                type="button"
                onClick={stream.retry}
                className="inline-flex items-center gap-1.5 rounded-full border-b-[2px] border-[#B93F27] bg-coral px-4 py-2 text-sm font-bold text-white"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                <span>{t("player.retry")}</span>
              </button>
            )}
            {stream.canRetry && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void onDeleteDraft()}
                className="inline-flex items-center gap-1.5 rounded-full border border-ink/25 bg-paper px-4 py-2 text-sm font-semibold text-ink hover:bg-card disabled:opacity-60"
              >
                {deleting ? (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                ) : (
                  <Trash2 aria-hidden="true" className="size-4 text-coral" />
                )}
                <span>{t("player.deleteDraft")}</span>
              </button>
            )}
            <Link
              href="/new"
              className="rounded-full px-4 py-2 text-sm font-semibold"
              style={{ background: TOKENS.ink, color: TOKENS.paper }}
            >
              {t("player.askNew")}
            </Link>
            <Link
              href="/notebooks"
              className="text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
            >
              {t("player.backToNotebooks")}
            </Link>
          </div>
        </div>
      </main>
    );
  }
  return desktop ? <DesktopLessonShell /> : <MobileLessonShell />;
}

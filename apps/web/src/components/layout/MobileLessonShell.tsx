// ---- Path: apps/web/src/components/layout/MobileLessonShell.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { LocaleSwitcher } from "../ui/LocaleSwitcher";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { BrandLogo } from "../brand/BrandLogo";
import { ActionBar } from "../controls/ActionBar";
import { TextQuestionDrawer } from "../controls/TextQuestionDrawer";
import { usePlayer } from "../player/PlayerProvider";
import { ApiProvidersButton } from "../settings/ApiProvidersButton";
import { CaptionBar } from "../tutor/CaptionBar";
import { TutorStatus } from "../tutor/TutorStatus";
import { BoardStage } from "../whiteboard/BoardStage";
import { PdfPageDrawer } from "../whiteboard/PdfPageDrawer";

/** < 1024 px (verified at 375). Board fills the screen; captions + Raise Hand pinned below; Q&A is a bottom sheet. */
export function MobileLessonShell() {
  const { meta } = usePlayer();
  const { t } = useLocale();
  return (
    <div className="flex h-dvh flex-col" style={{ background: TOKENS.paper, color: TOKENS.ink, paddingTop: "env(safe-area-inset-top, 0px)" }}>
      <header className="flex items-center gap-2 px-4 py-2">
        <BrandLogo size="sm" variant="mark" />
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{meta?.title}</h1>
        <ApiProvidersButton compact />
        <LocaleSwitcher />
        {meta?.fixture && (
          <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: TOKENS.marker }}>{t("player.sample")}</span>
        )}
      </header>
      <div className="min-h-0 flex-1 px-2">
        <BoardStage />
      </div>
      <TutorStatus />
      <CaptionBar compact />
      <TextQuestionDrawer variant="sheet" />
      <ActionBar compact />
      <PdfPageDrawer />
    </div>
  );
}

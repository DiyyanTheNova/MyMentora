// ---- Path: apps/web/src/components/whiteboard/SubViewSheet.tsx ----
// I-4: the Q&A answer is a SEPARATE layer. While it is open the main board is unmounted (it is pure derived state
// and re-mounts identically), which also keeps `#board-capture-root` unique for Circle & Ask.
"use client";
import { TOKENS } from "@tutor/shared";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";
import { Whiteboard } from "./Whiteboard";

export function SubViewSheet() {
  const { sub, openPage } = usePlayer();
  const { t } = useLocale();
  return (
    <div className="absolute inset-0 z-10 flex flex-col" style={{ background: TOKENS.paper }}>
      <div
        className="px-4 py-2 text-xs font-semibold uppercase tracking-wider"
        style={{ color: TOKENS.coral, borderBottom: `1px solid ${TOKENS.border}` }}
      >
        {t("qa.side_note")}
      </div>
      <div className="min-h-0 flex-1">
        {sub.slide ? (
          <Whiteboard slide={sub.slide} stepIndex={sub.stepIndex} revealed={sub.revealed} onOpenPage={openPage} />
        ) : (
          <p className="p-6 text-sm" style={{ color: TOKENS.inkMuted }} role="status">{t("qa.thinking")}</p>
        )}
      </div>
    </div>
  );
}

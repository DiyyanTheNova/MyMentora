// ---- Path: apps/web/src/components/controls/KokoroOptInDialog.tsx ----
"use client";
import { TOKENS } from "@tutor/shared";
import { useEffect, useRef } from "react";
import { useLocale } from "../../lib/i18n/LocaleProvider";

type Props = { open: boolean; onAccept(): void; onDecline(): void };

export function KokoroOptInDialog({ open, onAccept, onDecline }: Props) {
  const { t } = useLocale();
  const decline = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    decline.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDecline();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onDecline]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(20,23,34,0.45)" }}>
      <div role="dialog" aria-modal="true" aria-labelledby="kokoro-title" className="w-full max-w-sm rounded-2xl p-5" style={{ background: TOKENS.card, border: `1px solid ${TOKENS.border}`, color: TOKENS.ink }}>
        <h2 id="kokoro-title" className="text-lg font-semibold">{t("kokoro.title")}</h2>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: TOKENS.inkMuted }}>{t("kokoro.body")}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button ref={decline} type="button" onClick={onDecline} className="rounded-full px-4 py-2 text-sm font-semibold" style={{ border: `1px solid ${TOKENS.border}` }}>
            {t("kokoro.no")}
          </button>
          <button type="button" onClick={onAccept} className="rounded-full px-4 py-2 text-sm font-semibold" style={{ background: TOKENS.ink, color: TOKENS.paper }}>
            {t("kokoro.yes")}
          </button>
        </div>
      </div>
    </div>
  );
}

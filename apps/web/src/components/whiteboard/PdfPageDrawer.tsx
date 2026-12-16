// ---- Path: apps/web/src/components/whiteboard/PdfPageDrawer.tsx ----
// D18: citations open a server-rendered PNG fetched with auth → blob: URL. The raw PDF never reaches the browser.
"use client";
import { TOKENS } from "@tutor/shared";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fetchPageBlobUrl } from "../../lib/api-client";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { usePlayer } from "../player/PlayerProvider";

type View = { status: "loading" | "ready" | "error"; url: string | null };

export function PdfPageDrawer() {
  const { pdfPage, closePage, lessonId } = usePlayer();
  const { t } = useLocale();
  const [view, setView] = useState<View>({ status: "loading", url: null });
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (pdfPage === null) return;
    const ctl = new AbortController();
    let url: string | null = null;
    setView({ status: "loading", url: null });
    void fetchPageBlobUrl(lessonId, pdfPage, ctl.signal).then(
      (u) => {
        if (ctl.signal.aborted) {
          URL.revokeObjectURL(u);
          return;
        }
        url = u;
        setView({ status: "ready", url: u });
      },
      () => {
        if (!ctl.signal.aborted) setView({ status: "error", url: null });
      },
    );
    return () => {
      ctl.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdfPage, lessonId]);

  useEffect(() => {
    if (pdfPage === null) return;
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePage();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pdfPage, closePage]);

  if (pdfPage === null) return null;
  return (
    <aside
      role="dialog"
      aria-label={`${t("pdf.title")} ${pdfPage}`}
      className="fixed right-0 top-0 z-40 flex h-full w-[min(92vw,520px)] flex-col shadow-2xl"
      style={{ background: TOKENS.card, borderLeft: `1px solid ${TOKENS.border}` }}
    >
      <header className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${TOKENS.border}` }}>
        <h2 className="text-sm font-semibold" style={{ color: TOKENS.ink }}>{t("pdf.title")} · p. {pdfPage}</h2>
        <button ref={closeBtn} type="button" onClick={closePage} aria-label={t("pdf.close")} className="rounded-full p-2">
          <X aria-hidden size={18} />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {view.status === "loading" && <p className="text-sm" style={{ color: TOKENS.inkMuted }} role="status">{t("pdf.loading")}</p>}
        {view.status === "error" && <p className="text-sm" style={{ color: TOKENS.coral }} role="alert">{t("pdf.error")}</p>}
        {view.status === "ready" && view.url && (
          <img src={view.url} alt={`${t("pdf.title")} ${pdfPage}`} className="h-auto w-full rounded-md" style={{ border: `1px solid ${TOKENS.border}` }} />
        )}
      </div>
    </aside>
  );
}

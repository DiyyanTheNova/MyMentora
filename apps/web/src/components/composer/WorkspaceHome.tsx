// ---- Path: apps/web/src/components/composer/WorkspaceHome.tsx ----
"use client";

import { TOKENS } from "@tutor/shared";
import { BookOpen, ChevronRight, History, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Composer } from "@/components/composer/Composer";
import { DemoShowcase } from "@/components/composer/DemoShowcase";
import { ApiProvidersButton } from "@/components/settings/ApiProvidersButton";
import { TutorAvatar, TutorPickerModal } from "@/components/tutor/TutorPickerModal";
import { LocaleSwitcher } from "@/components/ui/LocaleSwitcher";
import { UiSoundToggle } from "@/components/ui/UiSoundToggle";
import { useAuthSession } from "@/hooks/useAuthSession";
import { getSupabase } from "@/lib/auth-token";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { loadPrefs, type TutorPersonaId } from "@/lib/prefs";

type RecentBoard = {
  id: string;
  title: string;
  mode: string;
};

export function WorkspaceHome() {
  const { t } = useLocale();
  const { user } = useAuthSession();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [recent, setRecent] = useState<RecentBoard[]>([]);
  const [personaId, setPersonaId] = useState<TutorPersonaId>("lulu");
  const [tutorModalOpen, setTutorModalOpen] = useState(false);

  useEffect(() => {
    setPersonaId(loadPrefs().tutorPersona);
  }, []);

  useEffect(() => {
    let active = true;
    const sb = getSupabase();
    if (!sb || !user?.id) return;
    const loadHistory = async () => {
      try {
        const { data } = await sb
          .from("lessons")
          .select("id,title,mode")
          .eq("status", "ready")
          .order("created_at", { ascending: false })
          .limit(15);
        if (!active || !Array.isArray(data)) return;
        const clean = data
          .filter(
            (r): r is RecentBoard =>
              typeof r?.id === "string" &&
              typeof r?.title === "string" &&
              r.title.trim().length > 0 &&
              r.title.trim().toLowerCase() !== "untitled lesson",
          )
          .slice(0, 10);
        setRecent(clean);
      } catch {
        /* non-fatal */
      }
    };
    void loadHistory();
    const onFocus = () => void loadHistory();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [user?.id]);

  return (
    <div
      className="flex min-h-dvh w-full text-ink antialiased"
      style={{ backgroundColor: TOKENS.paper }}
    >
      {/* Collapsible Left History Sidebar (Desktop) */}
      {sidebarOpen && (
        <aside
          className="hidden w-64 shrink-0 flex-col justify-between bg-card p-3 md:flex"
          style={{ borderRight: `1px solid ${TOKENS.border}` }}
        >
          <div>
            <div className="mb-3 flex items-center justify-between px-2 py-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {t("ws.history")}
              </span>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label={t("tutor.close")}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted hover:bg-paper hover:text-ink"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>

            {recent.length === 0 ? (
              <p className="px-2 py-4 text-xs text-ink-muted">{t("ws.noHistory")}</p>
            ) : (
              <ul className="space-y-1">
                {recent.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/lesson/${item.id}`}
                      className="block truncate rounded-xl px-2.5 py-2 text-xs font-medium text-ink transition hover:bg-paper"
                    >
                      {item.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Link
            href="/notebooks"
            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-ink-muted transition hover:bg-paper hover:text-ink"
          >
            <History className="size-3.5" aria-hidden />
            <span>{t("ws.allHistory")}</span>
          </Link>
        </aside>
      )}

      {/* Main Airy Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex w-full items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label={t("ws.history")}
                className="hidden h-9 w-9 items-center justify-center rounded-xl border border-ink/15 bg-card text-ink transition-colors hover:bg-paper md:inline-flex"
              >
                <Menu className="size-4" aria-hidden="true" />
              </button>
            )}
            <Link href="/" aria-label={t("nav.home")} className="inline-flex items-center rounded-lg">
              <BrandLogo size="sm" />
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <ApiProvidersButton />
            <UiSoundToggle />
            <LocaleSwitcher />
            <Link
              href="/notebooks"
              className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-card px-3.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-paper"
            >
              <BookOpen className="size-3.5 text-[#1E3A7A]" aria-hidden="true" />
              <span className="hidden sm:inline">{t("nav.yourNotebooks")}</span>
            </Link>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-6 px-4 pb-12 pt-2 sm:px-6">
          {/* Tutor Avatar + Speech Prompt */}
          <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-3 text-center sm:flex-row">
            <button
              type="button"
              onClick={() => setTutorModalOpen(true)}
              aria-label={t("tutor.pickTitle")}
              title={t("tutor.pickTitle")}
              className="rounded-full transition hover:scale-105"
            >
              <TutorAvatar id={personaId} size={52} />
            </button>
            <h1
              className="rounded-2xl bg-card px-5 py-3 font-display text-xl font-bold tracking-tight text-ink shadow-xs sm:text-2xl"
              style={{ border: `1px solid ${TOKENS.border}` }}
            >
              {t("ws.heroPre")}{" "}
              <span className="marker-swipe">{t("ws.heroHighlight")}</span>
              {t("ws.heroPost")}
            </h1>
          </div>

          <Composer />

          <DemoShowcase />

          {recent.length > 0 && (
            <section aria-label={t("ws.recentBoards")} className="mx-auto w-full max-w-5xl space-y-3 pt-2">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                <span>{t("ws.recentBoards")}</span>
                <Link href="/notebooks" className="inline-flex items-center gap-0.5 hover:text-ink">
                  <span>{t("ws.allHistory")}</span>
                  <ChevronRight className="size-3.5" aria-hidden />
                </Link>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {recent.slice(0, 3).map((item) => (
                  <Link
                    key={item.id}
                    href={`/lesson/${item.id}`}
                    className="group relative flex flex-col justify-between rounded-2xl bg-card p-3.5 shadow-xs transition hover:-translate-y-0.5 hover:shadow-sm"
                    style={{ border: `1px solid ${TOKENS.border}` }}
                  >
                    <span
                      className="mb-2 inline-block self-end rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={{ background: TOKENS.ink, color: "#FFFFFF" }}
                    >
                      {t("ws.continue")}
                    </span>
                    <p className="line-clamp-2 text-xs font-semibold text-ink">{item.title}</p>
                    <p className="mt-1 text-[11px] text-ink-muted">{item.mode.replace(/_/g, " ")}</p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <p className="text-center text-xs text-ink-muted">{t("new.privacy")}</p>
        </main>
      </div>

      <TutorPickerModal
        open={tutorModalOpen}
        onClose={() => setTutorModalOpen(false)}
        selectedId={personaId}
        onSelect={(chosen) => setPersonaId(chosen.id)}
      />
    </div>
  );
}

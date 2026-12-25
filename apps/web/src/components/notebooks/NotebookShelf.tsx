// ---- Path: apps/web/src/components/notebooks/NotebookShelf.tsx ----
"use client";

import { FolderInput, MoreVertical, Plus, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { KeepLessonModal } from "@/components/notebooks/KeepLessonModal";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LocaleSwitcher } from "@/components/ui/LocaleSwitcher";
import { UiSoundToggle } from "@/components/ui/UiSoundToggle";
import { useAuthSession } from "@/hooks/useAuthSession";
import { deleteLesson } from "@/lib/api-client";
import { getSupabase } from "@/lib/auth-token";
import { mapApiError, mapAuthDiagnostic, type MappedApiError } from "@/lib/errors/map-api-error";
import type { StringKey } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";

type ShelfKind = "revise_before_test" | "still_confusing" | "custom";

type NotebookRow = {
  id: string;
  subject: string;
  shelf: ShelfKind;
};

type LessonRow = {
  id: string;
  title: string;
  mode: "topic_explainer" | "socratic_helper" | "exam_prep";
  language: "en" | "bn" | "banglish";
  status: string;
  notebook_id: string | null;
  progress_slide: number;
  progress_step: number;
  created_at: string;
};

type FilterKey = "all" | ShelfKind;

type GuestShelfCache = {
  notebooks: NotebookRow[];
  lessonMap: Record<string, string>;
};

const GUEST_CACHE_KEY = "mymentora.guest_shelves.v1";

function loadGuestShelfCache(): GuestShelfCache {
  try {
    const raw = window.sessionStorage.getItem(GUEST_CACHE_KEY);
    if (!raw) return { notebooks: [], lessonMap: {} };
    const parsed = JSON.parse(raw) as Partial<GuestShelfCache>;
    return {
      notebooks: Array.isArray(parsed.notebooks) ? parsed.notebooks : [],
      lessonMap: parsed.lessonMap && typeof parsed.lessonMap === "object" ? parsed.lessonMap : {},
    };
  } catch {
    return { notebooks: [], lessonMap: {} };
  }
}

function saveGuestShelfCache(cache: GuestShelfCache): void {
  try {
    window.sessionStorage.setItem(GUEST_CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* ignore */
  }
}

const SHELF_LABEL_KEYS: Record<ShelfKind, StringKey> = {
  revise_before_test: "notebooks.shelf.revise_before_test",
  still_confusing: "notebooks.shelf.still_confusing",
  custom: "notebooks.shelf.custom",
};

export function NotebookShelf() {
  const { locale, t, tr } = useLocale();
  const { user, isAnonymous, loading: authLoading, authErrorStatus, retrySession } = useAuthSession();
  const [notebooks, setNotebooks] = useState<NotebookRow[]>([]);
  const [guestLessonMap, setGuestLessonMap] = useState<Record<string, string>>({});
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [selectedNotebookId, setSelectedNotebookId] = useState<string | null>(null);
  const [showNewShelf, setShowNewShelf] = useState(false);
  const [newSubject, setNewSubject] = useState("");
  const [shelfFeedback, setShelfFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [modalOpen, setModalOpen] = useState(true);

  const loadData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setActionError(null);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setActionError("error.offline");
      setLoading(false);
      return;
    }
    const supabase = getSupabase();
    const guestCache = loadGuestShelfCache();

    const [nbRes, lsRes] = await Promise.all([
      supabase.from("notebooks").select("id, subject, shelf").order("created_at", { ascending: false }),
      supabase
        .from("lessons")
        .select("id, title, mode, language, status, notebook_id, progress_slide, progress_step, created_at")
        .order("created_at", { ascending: false })
        .limit(60),
    ]);

    const mergedNotebooks: NotebookRow[] = [...((nbRes.data as NotebookRow[] | null) ?? [])];
    for (const g of guestCache.notebooks) {
      if (!mergedNotebooks.some((n) => n.id === g.id)) mergedNotebooks.push(g);
    }
    setNotebooks(mergedNotebooks);
    setGuestLessonMap(guestCache.lessonMap);
    if (!lsRes.error && lsRes.data) {
      setLessons(lsRes.data as LessonRow[]);
    } else if (lsRes.error) {
      setActionError(lsRes.error);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (!authLoading) void loadData();
  }, [authLoading, loadData]);

  const notebookMap = useMemo(() => new Map(notebooks.map((n) => [n.id, n])), [notebooks]);

  const effectiveNotebookId = useCallback(
    (l: LessonRow): string | null => guestLessonMap[l.id] ?? l.notebook_id,
    [guestLessonMap],
  );

  const incompleteCount = useMemo(
    () => lessons.filter((l) => l.status !== "ready").length,
    [lessons],
  );
  const failedLessons = useMemo(
    () => lessons.filter((l) => l.status === "failed"),
    [lessons],
  );

  const filteredLessons = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = lessons.filter((l) => {
      if (!showIncomplete && l.status !== "ready") return false;
      const titleText = (l.title || t("notebooks.untitled")).toLowerCase();
      if (q && !titleText.includes(q)) return false;

      const nbId = effectiveNotebookId(l);
      if (selectedNotebookId && nbId !== selectedNotebookId) return false;
      if (filter !== "all") {
        const nb = nbId ? notebookMap.get(nbId) : undefined;
        if (!nb || nb.shelf !== filter) return false;
      }
      return true;
    });
    // Sort ready lessons above incomplete/failed drafts while preserving recency within each group.
    return [...list].sort((a, b) => {
      const aReady = a.status === "ready" ? 0 : 1;
      const bReady = b.status === "ready" ? 0 : 1;
      return aReady - bReady;
    });
  }, [lessons, search, selectedNotebookId, filter, notebookMap, effectiveNotebookId, showIncomplete, t]);

  const onCreateShelf = async (e: FormEvent) => {
    e.preventDefault();
    const subject = newSubject.trim();
    if (!subject || !user) return;
    setShelfFeedback(null);
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("notebooks")
      .insert({ owner_id: user.id, subject, shelf: "custom" })
      .select("id, subject, shelf")
      .single();

    if (!error && data) {
      const row = data as NotebookRow;
      setNotebooks((prev) => [row, ...prev]);
      setNewSubject("");
      setShowNewShelf(false);
      setFilter("all");
      setSelectedNotebookId(row.id);
      return;
    }

    // Anonymous guests hit notebooks_insert_own RLS (is_anonymous = false): store in session cache with clear notice.
    if (isAnonymous) {
      const localRow: NotebookRow = {
        id: `guest-custom-${crypto.randomUUID()}`,
        subject,
        shelf: "custom",
      };
      setNotebooks((prev) => [localRow, ...prev]);
      const cache = loadGuestShelfCache();
      saveGuestShelfCache({ ...cache, notebooks: [localRow, ...cache.notebooks] });
      setNewSubject("");
      setShowNewShelf(false);
      setFilter("all");
      setSelectedNotebookId(localRow.id);
      setShelfFeedback(t("notebooks.guestShelfNotice"));
      return;
    }

    setShelfFeedback(t("notebooks.shelfError"));
    setActionError(error ?? "notebooks.shelfError");
  };

  const assignLessonShelf = async (
    lesson: LessonRow,
    target: { shelf: ShelfKind; notebookId?: string; label: string },
  ) => {
    setMenuOpenId(null);
    setShelfFeedback(null);
    if (!user) return;

    let nbId = target.notebookId;
    if (!nbId) {
      const existing = notebooks.find((n) => n.shelf === target.shelf);
      if (existing) {
        nbId = existing.id;
      } else {
        const supabase = getSupabase();
        const { data, error } = await supabase
          .from("notebooks")
          .insert({ owner_id: user.id, subject: target.label, shelf: target.shelf })
          .select("id, subject, shelf")
          .single();
        if (!error && data) {
          const created = data as NotebookRow;
          setNotebooks((prev) => [created, ...prev]);
          nbId = created.id;
        } else {
          const guestRow: NotebookRow = {
            id: `guest-${target.shelf}-${crypto.randomUUID()}`,
            subject: target.label,
            shelf: target.shelf,
          };
          setNotebooks((prev) => [guestRow, ...prev]);
          const cache = loadGuestShelfCache();
          saveGuestShelfCache({ ...cache, notebooks: [guestRow, ...cache.notebooks] });
          nbId = guestRow.id;
          if (isAnonymous) setShelfFeedback(t("notebooks.guestShelfNotice"));
        }
      }
    }

    if (!nbId) return;
    const isGuestNb = nbId.startsWith("guest-");

    if (!isGuestNb) {
      const supabase = getSupabase();
      const { error } = await supabase.from("lessons").update({ notebook_id: nbId }).eq("id", lesson.id);
      if (!error) {
        setLessons((prev) => prev.map((l) => (l.id === lesson.id ? { ...l, notebook_id: nbId } : l)));
        setGuestLessonMap((prev) => {
          const next = { ...prev };
          delete next[lesson.id];
          const cache = loadGuestShelfCache();
          saveGuestShelfCache({ ...cache, lessonMap: next });
          return next;
        });
        return;
      }
    }

    setGuestLessonMap((prev) => {
      const next = { ...prev, [lesson.id]: nbId };
      const cache = loadGuestShelfCache();
      saveGuestShelfCache({ ...cache, lessonMap: next });
      return next;
    });
  };

  const onDeleteLesson = async (lessonId: string) => {
    setMenuOpenId(null);
    setShelfFeedback(null);
    setActionError(null);
    try {
      await deleteLesson(lessonId);
    } catch (apiErr) {
      const { error } = await getSupabase().from("lessons").delete().eq("id", lessonId);
      if (error) {
        setActionError(apiErr);
        setShelfFeedback(t("notebooks.deleteError"));
        return;
      }
    }
    setLessons((prev) => prev.filter((l) => l.id !== lessonId));
  };

  const onClearFailed = async () => {
    if (failedLessons.length === 0) return;
    setShelfFeedback(null);
    for (const row of failedLessons) {
      await onDeleteLesson(row.id);
    }
  };

  const shelfCounts = useMemo(() => {
    let revise = 0;
    let confusing = 0;
    let custom = 0;
    for (const l of lessons) {
      const nbId = effectiveNotebookId(l);
      const nb = nbId ? notebookMap.get(nbId) : undefined;
      if (nb?.shelf === "revise_before_test") revise += 1;
      else if (nb?.shelf === "still_confusing") confusing += 1;
      else if (nb?.shelf === "custom") custom += 1;
    }
    return { total: lessons.length, revise, confusing, custom };
  }, [lessons, notebookMap, effectiveNotebookId]);

  const customShelves = useMemo(() => notebooks.filter((n) => n.shelf === "custom"), [notebooks]);
  const readyCount = useMemo(() => lessons.filter((l) => l.status === "ready").length, [lessons]);
  const showShelves = readyCount > 0 || customShelves.length > 0;
  const mappedError: MappedApiError | null =
    actionError !== null
      ? mapApiError(actionError, locale, { authErrorStatus })
      : authErrorStatus !== null
        ? mapAuthDiagnostic(authErrorStatus, locale)
        : null;

  return (
    <div className="min-h-dvh w-full bg-card text-ink antialiased">
      <div className="mx-auto flex min-h-dvh w-full max-w-[1280px] flex-col gap-4 px-6 py-4">
        {/* Top Bar */}
        <header className="flex w-full items-center justify-between gap-4 py-1">
          <Link href="/" aria-label={t("nav.home")} className="inline-flex items-center rounded-lg">
            <BrandLogo size="md" />
          </Link>

          <div className="flex items-center gap-3">
            <UiSoundToggle />
            <LocaleSwitcher />

            <Link
              href="/new"
              className="inline-flex items-center gap-1.5 rounded-full border-b-[3px] border-[#B93F27] bg-[#E0563B] px-5 py-2 text-sm font-bold text-white shadow-sm transition-transform hover:-translate-y-0.5"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{t("nav.newPage")}</span>
            </Link>
          </div>
        </header>

        {/* Main Open Dot-Grid Notebook Container with Yellow Stacked Page Shadow */}
        <main className="relative flex flex-1 flex-col pb-2 pr-2">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 translate-x-2 translate-y-2 rounded-[20px] bg-[#F7D147]"
          />

          <div className="dot-grid relative z-10 flex flex-1 flex-col overflow-hidden rounded-[20px] border-[1.5px] border-ink lg:flex-row">
            {/* Left Sidebar Drawer */}
            <aside
              aria-label={t("notebooks.title")}
              className="flex w-full shrink-0 flex-col gap-6 border-b-[1.5px] border-ink bg-paper p-6 lg:w-[300px] lg:border-b-0 lg:border-r-[1.5px]"
            >
              <div className="flex flex-col gap-2.5">
                <Link
                  href="/new"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border-b-[3px] border-[#B93F27] bg-[#E0563B] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-transform hover:-translate-y-0.5"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  <span>{t("nav.newPage")}</span>
                </Link>

                <label className="relative block">
                  <span className="sr-only">{t("notebooks.search")}</span>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#5C6470]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t("notebooks.search")}
                    className="w-full rounded-full border border-ink/25 bg-card py-1.5 pl-9 pr-4 text-sm text-ink placeholder:text-[#5C6470]"
                  />
                </label>
              </div>

              {showShelves && (
                <section aria-label={t("notebooks.shelves")} className="flex flex-col gap-1">
                  <h2 className="mb-1 text-xs font-semibold uppercase tracking-widest text-[#5C6470]">
                    {t("notebooks.shelves")}
                  </h2>

                  <button
                    type="button"
                    onClick={() => {
                      setFilter("all");
                      setSelectedNotebookId(null);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${
                      filter === "all" && !selectedNotebookId ? "border border-ink/15 bg-card font-semibold" : "hover:bg-card"
                    }`}
                  >
                    <span className="size-2.5 shrink-0 rounded-full bg-ink" aria-hidden="true" />
                    <span>
                      {t("notebooks.allLessons")} ({shelfCounts.total})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFilter("revise_before_test");
                      setSelectedNotebookId(null);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${
                      filter === "revise_before_test" ? "border border-ink/15 bg-card font-semibold" : "hover:bg-card"
                    }`}
                  >
                    <span className="size-2.5 shrink-0 rounded-full border border-ink/30 bg-[#F7D147]" aria-hidden="true" />
                    <span>
                      {t("notebooks.shelf.revise_before_test")} ({shelfCounts.revise})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFilter("still_confusing");
                      setSelectedNotebookId(null);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${
                      filter === "still_confusing" ? "border border-ink/15 bg-card font-semibold" : "hover:bg-card"
                    }`}
                  >
                    <span className="size-2.5 shrink-0 rounded-full bg-[#E0563B]" aria-hidden="true" />
                    <span>
                      {t("notebooks.shelf.still_confusing")} ({shelfCounts.confusing})
                    </span>
                  </button>

                  {customShelves.map((nb) => (
                    <button
                      key={nb.id}
                      type="button"
                      onClick={() => {
                        setFilter("all");
                        setSelectedNotebookId(nb.id);
                      }}
                      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${
                        selectedNotebookId === nb.id ? "border border-ink/15 bg-card font-semibold" : "hover:bg-card"
                      }`}
                    >
                      <span className="size-2.5 shrink-0 rounded-full bg-[#1E3A7A]" aria-hidden="true" />
                      <span className="truncate">{nb.subject}</span>
                    </button>
                  ))}

                  {showNewShelf ? (
                    <form onSubmit={(e) => void onCreateShelf(e)} className="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        maxLength={60}
                        autoFocus
                        value={newSubject}
                        onChange={(e) => setNewSubject(e.target.value)}
                        placeholder={t("notebooks.shelfPlaceholder")}
                        className="min-w-0 flex-1 rounded-lg border border-ink/25 bg-card px-2.5 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-ink px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        {t("notebooks.add")}
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowNewShelf(true)}
                      className="mt-1 flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold text-[#5C6470] hover:bg-card hover:text-ink"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{t("notebooks.newShelf")}</span>
                    </button>
                  )}

                  {shelfFeedback && (
                    <p role="status" className="mt-2 rounded-lg border border-ink/15 bg-card px-2.5 py-1.5 text-[11px] text-ink-muted">
                      {shelfFeedback}
                    </p>
                  )}
                </section>
              )}

              {readyCount > 0 && (
                <section aria-label={t("notebooks.recent")} className="flex flex-col gap-1.5 border-t border-ink/15 pt-4">
                  <h2 className="mb-1 text-xs font-semibold uppercase tracking-widest text-[#5C6470]">
                    {t("notebooks.recent")}
                  </h2>
                  {lessons
                    .filter((l) => l.status === "ready")
                    .slice(0, 3)
                    .map((l) => (
                      <Link
                        key={l.id}
                        href={`/lesson/${l.id}`}
                        className="flex items-center justify-between rounded-lg border border-ink/15 bg-card px-3 py-2 text-sm hover:border-ink"
                      >
                        <span className="truncate font-medium">{l.title || t("notebooks.untitled")}</span>
                        <span className="ml-2 shrink-0 text-xs text-[#5C6470]">S{l.progress_slide + 1}</span>
                      </Link>
                    ))}
                </section>
              )}
            </aside>

            {/* Main Content Area */}
            <section aria-label={t("notebooks.title")} className="flex flex-1 flex-col gap-5 p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h1 className="font-display text-3xl font-bold tracking-tight text-ink">
                  {t("notebooks.title")}
                </h1>

                {showShelves && (
                  <div role="tablist" aria-label={t("notebooks.shelves")} className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { key: "all", labelKey: "notebooks.filter.all" },
                        { key: "revise_before_test", labelKey: "notebooks.shelf.revise_before_test" },
                        { key: "still_confusing", labelKey: "notebooks.shelf.still_confusing" },
                        { key: "custom", labelKey: "notebooks.filter.custom" },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.key}
                        type="button"
                        role="tab"
                        aria-selected={filter === pill.key && !selectedNotebookId}
                        onClick={() => {
                          setFilter(pill.key);
                          setSelectedNotebookId(null);
                        }}
                        className={`rounded-full px-4 py-1 text-xs font-semibold transition-colors ${
                          filter === pill.key && !selectedNotebookId
                            ? "bg-ink text-white"
                            : "border border-ink/20 bg-card text-ink hover:bg-[#FFF8F4]"
                        }`}
                      >
                        {t(pill.labelKey)}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {mappedError && (
                <ErrorBanner
                  error={mappedError}
                  onRetrySession={
                    mappedError.showRetrySession
                      ? () => {
                          void retrySession().then((ok) => {
                            if (ok) void loadData();
                          });
                        }
                      : undefined
                  }
                  onRetry={mappedError.retryable && !mappedError.showRetrySession ? () => void loadData() : undefined}
                />
              )}

              {incompleteCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink/15 bg-paper px-3.5 py-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowIncomplete((v) => !v)}
                    className="font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    {showIncomplete
                      ? t("notebooks.hideDrafts", { n: incompleteCount })
                      : t("notebooks.showDrafts", { n: incompleteCount })}
                  </button>
                  {failedLessons.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void onClearFailed()}
                      className="inline-flex items-center gap-1 font-semibold text-coral hover:underline"
                    >
                      <Trash2 aria-hidden="true" className="size-3.5" />
                      <span>{t("notebooks.cleanUpFailed", { n: failedLessons.length })}</span>
                    </button>
                  )}
                </div>
              )}

              {loading ? (
                <p className="text-sm text-[#5C6470]">{t("notebooks.loading")}</p>
              ) : filteredLessons.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-2xl border-[1.5px] border-dashed border-[#C8BFA8] bg-card/80 p-10 text-center">
                  <p className="font-hand text-2xl font-bold text-[#1E3A7A]">{t("notebooks.empty.title")}</p>
                  <p className="max-w-sm text-sm text-[#5C6470]">{t("notebooks.empty.body")}</p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <Link
                      href="/new"
                      className="rounded-xl border-b-[3px] border-[#B93F27] bg-[#E0563B] px-5 py-2.5 text-sm font-bold text-white"
                    >
                      {t("notebooks.empty.create")}
                    </Link>
                    <Link
                      href="/lesson/topic_explainer"
                      className="rounded-xl border-[1.5px] border-ink bg-card px-5 py-2.5 text-sm font-bold text-ink"
                    >
                      {t("notebooks.empty.sample")}
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredLessons.map((lesson) => {
                    const nbId = effectiveNotebookId(lesson);
                    const nb = nbId ? notebookMap.get(nbId) : undefined;
                    const shelfLabel = nb
                      ? nb.shelf === "custom"
                        ? nb.subject
                        : t(SHELF_LABEL_KEYS[nb.shelf])
                      : tr(`mode.${lesson.mode}.label`);
                    const progressPct = Math.min(100, Math.max(15, (lesson.progress_slide + 1) * 20));
                    const menuOpen = menuOpenId === lesson.id;
                    const isFailed = lesson.status === "failed";
                    const isDraft = lesson.status !== "ready" && !isFailed;
                    return (
                      <article
                        key={lesson.id}
                        className="group relative flex flex-col justify-between gap-3 rounded-xl border-[1.5px] border-ink bg-card p-4 shadow-sm transition-all duration-150 hover:border-b-4 hover:border-b-[#F7D147]"
                      >
                        <div>
                          <div className="dot-grid relative mb-3 flex h-24 items-center justify-center rounded-lg border border-ink/15 px-3 text-center">
                            <span className="line-clamp-2 font-hand text-xl font-bold text-[#1E3A7A]">
                              {lesson.title || t("notebooks.untitled")}
                            </span>
                            <button
                              type="button"
                              onClick={() => setMenuOpenId(menuOpen ? null : lesson.id)}
                              aria-label={t("notebooks.cardActions")}
                              aria-expanded={menuOpen}
                              className="absolute right-1.5 top-1.5 inline-flex size-7 items-center justify-center rounded-full border border-ink/15 bg-card/95 text-ink hover:bg-paper"
                            >
                              <MoreVertical aria-hidden="true" className="size-3.5" />
                            </button>
                          </div>

                          {menuOpen && (
                            <div
                              role="menu"
                              aria-label={t("notebooks.cardActions")}
                              className="absolute right-4 top-12 z-30 flex w-52 flex-col gap-0.5 rounded-xl border-[1.5px] border-ink bg-card p-1.5 shadow-lg text-xs"
                            >
                              <span className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                                {t("notebooks.moveTo")}
                              </span>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() =>
                                  void assignLessonShelf(lesson, {
                                    shelf: "revise_before_test",
                                    label: t("notebooks.shelf.revise_before_test"),
                                  })
                                }
                                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-ink hover:bg-paper"
                              >
                                <FolderInput aria-hidden="true" className="size-3.5 text-[#F7D147]" />
                                <span>{t("notebooks.shelf.revise_before_test")}</span>
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() =>
                                  void assignLessonShelf(lesson, {
                                    shelf: "still_confusing",
                                    label: t("notebooks.shelf.still_confusing"),
                                  })
                                }
                                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-ink hover:bg-paper"
                              >
                                <FolderInput aria-hidden="true" className="size-3.5 text-coral" />
                                <span>{t("notebooks.shelf.still_confusing")}</span>
                              </button>
                              {customShelves.map((nbOpt) => (
                                <button
                                  key={nbOpt.id}
                                  type="button"
                                  role="menuitem"
                                  onClick={() =>
                                    void assignLessonShelf(lesson, {
                                      shelf: "custom",
                                      notebookId: nbOpt.id,
                                      label: nbOpt.subject,
                                    })
                                  }
                                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-medium text-ink hover:bg-paper"
                                >
                                  <FolderInput aria-hidden="true" className="size-3.5 text-[#1E3A7A]" />
                                  <span className="truncate">{nbOpt.subject}</span>
                                </button>
                              ))}
                              <div className="my-1 h-px bg-ink/10" />
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void onDeleteLesson(lesson.id)}
                                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left font-semibold text-coral hover:bg-paper"
                              >
                                <Trash2 aria-hidden="true" className="size-3.5" />
                                <span>{t("notebooks.delete")}</span>
                              </button>
                            </div>
                          )}

                          <h2 className="line-clamp-1 font-hand text-xl font-bold text-[#1E3A7A]">
                            {lesson.title || t("notebooks.untitled")}
                          </h2>

                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center rounded-full border border-ink/15 bg-paper px-2.5 py-0.5 text-xs font-semibold text-[#5C6470]">
                              {shelfLabel}
                            </span>
                            {isFailed && (
                              <span className="inline-flex items-center rounded-full border border-coral/30 bg-card px-2 py-0.5 text-[11px] font-semibold text-coral">
                                {t("notebooks.failedBadge")}
                              </span>
                            )}
                            {isDraft && (
                              <span className="inline-flex items-center rounded-full border border-ink/15 bg-marker/40 px-2 py-0.5 text-[11px] font-semibold text-ink">
                                {t("notebooks.draftBadge")}
                              </span>
                            )}
                          </div>
                        </div>

                        <footer className="flex flex-col gap-2 border-t border-ink/10 pt-3">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-paper">
                            <div
                              className="h-full rounded-full bg-[#E0563B]"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold tabular-nums text-[#5C6470]">
                              {t("notebooks.slideStep", {
                                slide: lesson.progress_slide + 1,
                                step: lesson.progress_step + 1,
                              })}
                            </span>
                            <Link
                              href={`/lesson/${lesson.id}`}
                              className="font-bold text-[#B93F27] hover:underline"
                            >
                              {t("notebooks.resume")}
                            </Link>
                          </div>
                        </footer>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </main>
      </div>

      {isAnonymous && <KeepLessonModal open={modalOpen} onClose={() => setModalOpen(false)} />}
    </div>
  );
}

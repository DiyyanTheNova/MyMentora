// ---- Path: apps/web/src/components/composer/DemoLibraryModal.tsx ----
"use client";

import { DEMO_CATALOG, type DemoCatalogItem, type DemoCategory, type DemoSlug } from "@tutor/shared";
import { ArrowRight, Clock, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { StringKey } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";

type FilterValue = "all" | DemoCategory;

const FILTERS: ReadonlyArray<{ id: FilterValue; labelKey: StringKey }> = [
  { id: "all", labelKey: "new.demos.filter.all" },
  { id: "math", labelKey: "new.demos.filter.math" },
  { id: "physics", labelKey: "new.demos.filter.physics" },
  { id: "bio_chem", labelKey: "new.demos.filter.bio_chem" },
  { id: "cse", labelKey: "new.demos.filter.cse" },
  { id: "history", labelKey: "new.demos.filter.history" },
  { id: "bn", labelKey: "new.demos.filter.bn" },
];

const MODE_BADGE_KEY: Record<DemoCatalogItem["mode"], StringKey> = {
  topic_explainer: "mode.topic_explainer",
  socratic_helper: "mode.socratic_helper",
  exam_prep: "mode.exam_prep",
};

export function DemoLibraryModal({
  open,
  onClose,
  launchingSlug,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  launchingSlug: string | null;
  onSelect: (slug: DemoSlug, item: DemoCatalogItem) => void;
}) {
  const { locale, t } = useLocale();
  const [filter, setFilter] = useState<FilterValue>("all");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isBn = locale === "bn";
  const items = filter === "all" ? DEMO_CATALOG : DEMO_CATALOG.filter((d) => d.category === filter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(20, 23, 34, 0.36)" }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-library-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{ background: "#F6F0E4", border: "1.5px solid #141722", color: "#141722" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 px-5 py-4"
          style={{ background: "#FBF8F1", borderBottom: "1.5px solid #141722" }}
        >
          <div>
            <h2 id="demo-library-title" className="font-display text-xl font-bold text-[#141722]">
              {t("new.demos.modalTitle")}
            </h2>
            <p className="mt-0.5 text-xs text-[#5D616E]">{t("new.demos.modalSubtitle")}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("new.demos.close")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#141722] transition hover:bg-[#EFE7D8]"
            style={{ border: "1px solid #DFD5C3" }}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {/* Subject Filter Pills */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto px-5 py-3"
          style={{ background: "#F6F0E4", borderBottom: "1px solid #DFD5C3" }}
          role="tablist"
          aria-label={t("new.demos.modalTitle")}
        >
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(f.id)}
                className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition"
                style={{
                  background: active ? "#141722" : "#FBF8F1",
                  color: active ? "#F6F0E4" : "#141722",
                  border: active ? "1.5px solid #141722" : "1px solid #DFD5C3",
                }}
              >
                {t(f.labelKey)}
              </button>
            );
          })}
        </div>

        {/* Grid of Demo Cards */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((item) => {
              const busy = launchingSlug === item.slug;
              return (
                <button
                  key={item.slug}
                  type="button"
                  disabled={launchingSlug !== null}
                  onClick={() => onSelect(item.slug, item)}
                  className="group flex flex-col overflow-hidden rounded-xl bg-[#FBF8F1] text-left transition-transform duration-150 hover:-translate-y-0.5 disabled:opacity-60"
                  style={{ border: "1.5px solid #141722" }}
                >
                  <div className="relative overflow-hidden bg-[#F6F0E4] p-2" style={{ borderBottom: "1px solid #DFD5C3" }}>
                    <img
                      src={item.thumbnailPath}
                      alt={isBn ? item.titleBn : item.title}
                      className="h-36 w-full object-contain"
                      loading="lazy"
                    />
                    <span
                      className="absolute left-3 top-3 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                      style={{ background: "#FDE047", color: "#141722", border: "1px solid #141722" }}
                    >
                      {isBn ? item.subjectBn : item.subject}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                    <div>
                      <h3 className="text-sm font-bold leading-snug text-[#141722]">
                        {isBn ? item.titleBn : item.title}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-[#141722]"
                          style={{ background: "#EFE7D8", border: "1px solid #DFD5C3" }}
                        >
                          {t(MODE_BADGE_KEY[item.mode])}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#5D616E]">
                          <Clock className="size-3" aria-hidden />
                          {t("new.demos.minutes").replace("{n}", String(item.estimatedMinutes))}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-semibold text-[#D9534F]">
                      <span>{isBn ? item.highlightTagBn : item.highlightTag}</span>
                      {busy ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <ArrowRight
                          className="size-4 transition-transform group-hover:translate-x-0.5"
                          aria-hidden
                        />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

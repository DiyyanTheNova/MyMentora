// ---- Path: apps/web/src/components/composer/DemoShowcase.tsx ----
"use client";

import { DEMO_CATALOG, type DemoCatalogItem, type DemoCategory } from "@tutor/shared";
import { ArrowRight, Clock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { playUiSound } from "@/lib/audio/ui-sounds";
import type { StringKey } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { buildDemoHref } from "@/lib/routes/lesson-route";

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

/**
 * Full-width inline showcase of all 15 interactive demo lessons right on `/new`.
 * Every card is a direct `<Link href="/demo/[slug]">` — zero auth gate, zero API call, instant board load.
 */
export function DemoShowcase() {
  const { locale, t } = useLocale();
  const [filter, setFilter] = useState<FilterValue>("all");

  const isBn = locale === "bn";
  const items = filter === "all" ? DEMO_CATALOG : DEMO_CATALOG.filter((d) => d.category === filter);

  return (
    <section
      aria-labelledby="demo-showcase-heading"
      className="mx-auto w-full max-w-5xl space-y-4 pt-2"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            id="demo-showcase-heading"
            className="font-display text-lg font-bold tracking-tight text-[#141722] sm:text-xl"
          >
            {t("new.demos.showcaseTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-[#5D616E]">{t("new.demos.modalSubtitle")}</p>
        </div>

        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0"
          role="tablist"
          aria-label={t("new.demos.showcaseTitle")}
        >
          {FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playUiSound("click", { fromUserGesture: true });
                  setFilter(f.id);
                }}
                className="shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors"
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
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <Link
            key={item.slug}
            href={buildDemoHref(item.slug)}
            onClick={() => playUiSound("pop", { fromUserGesture: true })}
            className="group flex flex-col overflow-hidden rounded-2xl border-[1.5px] border-[#141722] bg-[#FBF8F1] text-left transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-[0_8px_24px_rgba(20,23,34,0.08)]"
          >
            <div
              className="relative overflow-hidden bg-[#F6F0E4] p-3"
              style={{ borderBottom: "1px solid #DFD5C3" }}
            >
              <img
                src={item.thumbnailPath}
                alt={isBn ? item.titleBn : item.title}
                className="h-36 w-full object-contain"
                loading="lazy"
              />
              <span
                className="absolute left-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                style={{ background: "#FDE047", color: "#141722", border: "1px solid #141722" }}
              >
                {isBn ? item.subjectBn : item.subject}
              </span>
            </div>

            <div className="flex flex-1 flex-col justify-between gap-3 p-4">
              <div>
                <h3 className="text-sm font-bold leading-snug text-[#141722]">
                  {isBn ? item.titleBn : item.title}
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-[#141722]"
                    style={{ background: "#EFE7D8", border: "1px solid #DFD5C3" }}
                  >
                    {t(MODE_BADGE_KEY[item.mode])}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#5D616E]">
                    <Clock className="size-3" aria-hidden="true" />
                    {t("new.demos.minutes").replace("{n}", String(item.estimatedMinutes))}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs font-bold text-[#D9534F]">
                <span className="truncate text-[11px] font-medium text-[#5D616E]">
                  {isBn ? item.highlightTagBn : item.highlightTag}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 pl-2">
                  <span>{t("new.demos.start")}</span>
                  <ArrowRight
                    className="size-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

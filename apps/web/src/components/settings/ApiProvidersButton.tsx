// ---- Path: apps/web/src/components/settings/ApiProvidersButton.tsx ----
"use client";

import { KeyRound } from "lucide-react";
import { useState } from "react";
import { useByokState } from "@/lib/byok-store";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { ApiProvidersModal } from "./ApiProvidersModal";

export function ApiProvidersButton({ compact = false }: { compact?: boolean }) {
  const { t } = useLocale();
  const byok = useByokState();
  const [open, setOpen] = useState(false);
  const usingCustom = byok.activeProvider !== "default";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("api.buttonAria")}
        title={t("api.modalTitle")}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full bg-card font-semibold text-ink shadow-xs transition hover:bg-paper ${
          compact ? "h-8 px-2.5 text-[11px]" : "h-8 px-3 text-xs"
        }`}
        style={{ border: "1.5px solid #141722" }}
      >
        <KeyRound className="size-3.5 text-[#141722]" aria-hidden />
        <span>{t("api.button")}</span>
        {usingCustom && (
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: "#1E8E5A" }}
            aria-hidden
          />
        )}
      </button>

      <ApiProvidersModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}

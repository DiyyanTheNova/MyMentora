// ---- Path: apps/web/src/components/notebooks/KeepLessonModal.tsx ----
"use client";

import { CheckCircle2, Sparkles, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useLocale } from "@/lib/i18n/LocaleProvider";

export function KeepLessonModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose(): void;
}) {
  const { t } = useLocale();
  const { isAnonymous, upgradeWithEmail, linkOAuth, error, clearError } = useAuthSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [upgraded, setUpgraded] = useState(false);

  if (!open || !isAnonymous) return null;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !email.trim() || password.length < 6) return;
    setBusy(true);
    const ok = await upgradeWithEmail(email, password);
    setBusy(false);
    if (ok) setUpgraded(true);
  };

  return (
    <aside
      aria-label={t("keepModal.title")}
      className="fixed bottom-6 right-6 z-40 flex w-[calc(100%-3rem)] max-w-[400px] flex-col gap-4 rounded-2xl border-[1.5px] border-ink bg-paper p-6 text-ink shadow-2xl"
    >
      <header className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-2xl font-bold leading-tight text-ink">
            {t("keepModal.title")}
          </h2>
          <p className="text-sm leading-snug text-[#5C6470]">
            {t("keepModal.body")}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            clearError();
            onClose();
          }}
          aria-label={t("keepModal.dismiss")}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#5C6470] transition-colors hover:bg-card hover:text-ink"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      {upgraded ? (
        <div className="flex items-center gap-2 rounded-xl border border-emerald bg-card p-3 text-sm font-semibold text-emerald">
          <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />
          <span>{t("keepModal.linked")}</span>
        </div>
      ) : (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void linkOAuth("google")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border-[1.5px] border-ink bg-card px-4 py-2.5 text-sm font-bold text-ink transition-colors hover:bg-[#FFF8F4] disabled:opacity-60"
          >
            <Sparkles className="size-4 text-[#E0563B]" aria-hidden="true" />
            <span>{t("keepModal.google")}</span>
          </button>

          <div className="flex items-center gap-2 text-xs text-[#5C6470]">
            <span className="h-px flex-1 bg-ink/15" />
            <span>{t("keepModal.orEmail")}</span>
            <span className="h-px flex-1 bg-ink/15" />
          </div>

          <form onSubmit={onSubmit} className="flex flex-col gap-2.5">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("keepModal.emailPlaceholder")}
              aria-label={t("keepModal.emailPlaceholder")}
              className="rounded-xl border border-ink/25 bg-card px-3 py-2 text-sm text-ink placeholder:text-[#5C6470]"
            />
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t("keepModal.passwordPlaceholder")}
              aria-label={t("keepModal.passwordPlaceholder")}
              className="rounded-xl border border-ink/25 bg-card px-3 py-2 text-sm text-ink placeholder:text-[#5C6470]"
            />
            {error && (
              <p role="alert" className="text-xs font-semibold text-coral">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center rounded-xl border-b-[3px] border-[#B93F27] bg-[#E0563B] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-transform hover:-translate-y-0.5 active:translate-y-0.5 disabled:opacity-60"
            >
              {busy ? t("keepModal.submitting") : t("keepModal.submit")}
            </button>
          </form>
        </>
      )}
    </aside>
  );
}

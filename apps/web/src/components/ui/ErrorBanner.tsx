// ---- Path: apps/web/src/components/ui/ErrorBanner.tsx ----
"use client";

import { ArrowRight, RefreshCw, RotateCcw, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import type { MappedApiError } from "@/lib/errors/map-api-error";
import { useLocale } from "@/lib/i18n/LocaleProvider";

export function ErrorBanner({
  error,
  onRetrySession,
  onRetry,
  onTrySample,
  className = "",
}: {
  error: MappedApiError;
  onRetrySession?: (() => void) | undefined;
  onRetry?: (() => void) | undefined;
  onTrySample?: (() => void) | undefined;
  className?: string;
}) {
  const { t } = useLocale();
  const [countdown, setCountdown] = useState<number | null>(
    error.autoRetrySeconds && onRetry ? error.autoRetrySeconds : null,
  );

  useEffect(() => {
    if (!error.autoRetrySeconds || !onRetry) {
      setCountdown(null);
      return;
    }
    setCountdown(error.autoRetrySeconds);
  }, [error.autoRetrySeconds, error.kind, error.message, onRetry]);

  useEffect(() => {
    if (countdown === null || !onRetry) return;
    if (countdown <= 0) {
      onRetry();
      setCountdown(null);
      return;
    }
    const timer = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, onRetry]);

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-coral/40 bg-card px-4 py-3 text-sm text-ink shadow-xs ${className}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {error.kind === "offline" && (
          <WifiOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-coral" />
        )}
        <div className="min-w-0 space-y-0.5">
          <p className="font-medium text-coral">{error.message}</p>
          {countdown !== null && countdown > 0 && (
            <p className="text-xs text-ink-muted tabular-nums">
              {t("error.coldStartRetrying", { seconds: countdown })}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {error.showRetrySession && onRetrySession && (
          <button
            type="button"
            onClick={onRetrySession}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/25 bg-ink px-3 py-1 text-xs font-bold text-paper transition-opacity hover:opacity-90"
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            <span>{t("error.authActionRetry")}</span>
          </button>
        )}

        {onRetry && !error.showRetrySession && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-bold text-ink transition-colors hover:bg-card"
          >
            <RotateCcw aria-hidden="true" className="size-3.5" />
            <span>{t("error.actionRetryNow")}</span>
          </button>
        )}

        {(error.showSampleLesson ?? false) && onTrySample && (
          <button
            type="button"
            onClick={onTrySample}
            className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-paper px-3 py-1 text-xs font-bold text-ink transition-colors hover:bg-marker/50"
          >
            <span>{t("error.actionTrySample")}</span>
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

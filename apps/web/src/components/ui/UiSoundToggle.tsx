// ---- Path: apps/web/src/components/ui/UiSoundToggle.tsx ----
"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";
import { playUiSound, setUiSoundsEnabled } from "@/lib/audio/ui-sounds";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { loadPrefs, savePrefs } from "@/lib/prefs";

export function UiSoundToggle({ className = "" }: { className?: string }) {
  const { t } = useLocale();
  // Always default true on SSR to prevent hydration mismatches.
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    const saved = loadPrefs().uiSoundsEnabled;
    setEnabled(saved);
    setUiSoundsEnabled(saved);
  }, []);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    setUiSoundsEnabled(next);
    const cur = loadPrefs();
    savePrefs({ ...cur, uiSoundsEnabled: next });
    if (next) {
      playUiSound("click", { fromUserGesture: true });
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={!enabled}
      aria-label={enabled ? t("sound.mute") : t("sound.unmute")}
      title={enabled ? t("sound.mute") : t("sound.unmute")}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-full border border-ink/20 bg-paper text-ink transition-colors hover:bg-card ${className}`}
    >
      {enabled ? (
        <Volume2 aria-hidden="true" className="size-3.5" />
      ) : (
        <VolumeX aria-hidden="true" className="size-3.5 text-ink-muted" />
      )}
    </button>
  );
}

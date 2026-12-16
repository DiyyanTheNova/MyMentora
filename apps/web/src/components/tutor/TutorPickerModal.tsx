// ---- Path: apps/web/src/components/tutor/TutorPickerModal.tsx ----
"use client";
import { TOKENS, type VoicePresetId } from "@tutor/shared";
import { Volume2, X } from "lucide-react";
import { useState } from "react";
import type { StringKey } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/LocaleProvider";
import { loadPrefs, savePrefs, type TutorPersonaId } from "../../lib/prefs";

export type TutorPersona = {
  id: TutorPersonaId;
  nameKey: StringKey;
  vibeKey: StringKey;
  preset: VoicePresetId;
  bg: string;
  shirt: string;
  hair: string;
  skin: string;
  accent?: string;
};

export const TUTOR_PERSONAS: readonly TutorPersona[] = [
  { id: "theo", nameKey: "tutor.theo.name", vibeKey: "tutor.theo.vibe", preset: "Puck", bg: "#DCEEFB", shirt: "#3B82F6", hair: "#1F2937", skin: "#F3C6A5", accent: "#FACC15" },
  { id: "nora", nameKey: "tutor.nora.name", vibeKey: "tutor.nora.vibe", preset: "Aoede", bg: "#DCFCE7", shirt: "#1E8E5A", hair: "#111827", skin: "#C6865C", accent: "#FDE047" },
  { id: "lulu", nameKey: "tutor.lulu.name", vibeKey: "tutor.lulu.vibe", preset: "Kore", bg: "#FCE7F3", shirt: "#EC4899", hair: "#18181B", skin: "#FAD4C0", accent: "#F472B6" },
  { id: "rocco", nameKey: "tutor.rocco.name", vibeKey: "tutor.rocco.vibe", preset: "Fenrir", bg: "#FEE2E2", shirt: "#D9534F", hair: "#1F2937", skin: "#9A6345", accent: "#64748B" },
  { id: "ziggy", nameKey: "tutor.ziggy.name", vibeKey: "tutor.ziggy.vibe", preset: "Charon", bg: "#EDE9FE", shirt: "#6366F1", hair: "#27272A", skin: "#E5B595", accent: "#FACC15" },
  { id: "miso", nameKey: "tutor.miso.name", vibeKey: "tutor.miso.vibe", preset: "Leda", bg: "#FEF3C7", shirt: "#EA580C", hair: "#C2410C", skin: "#FDBA74", accent: "#141722" },
];

export function getTutorPersona(id: TutorPersonaId): TutorPersona {
  return TUTOR_PERSONAS.find((p) => p.id === id) ?? TUTOR_PERSONAS[2]!;
}

export function TutorAvatar({ id, size = 44 }: { id: TutorPersonaId; size?: number }) {
  const p = getTutorPersona(id);
  const isCat = p.id === "miso";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0 rounded-full border border-ink/15"
    >
      <circle cx="32" cy="32" r="32" fill={p.bg} />
      <rect x="0" y="47" width="64" height="17" fill="#FDE68A" opacity="0.45" />
      {isCat ? (
        <>
          <polygon points="18,26 22,12 30,22" fill={p.skin} stroke="#141722" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="46,26 42,12 34,22" fill={p.skin} stroke="#141722" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="32" cy="34" r="14" fill={p.skin} stroke="#141722" strokeWidth="2" />
          <circle cx="27" cy="32" r="2" fill="#141722" />
          <circle cx="37" cy="32" r="2" fill="#141722" />
          <polygon points="30,36 34,36 32,39" fill="#D9534F" />
          <path d="M16 34H22M42 34H48M17 38H22M42 38H47" stroke="#141722" strokeWidth="1.5" strokeLinecap="round" />
        </>
      ) : (
        <>
          <path d="M16 58C16 47 22 43 32 43C42 43 48 47 48 58" fill={p.shirt} stroke="#141722" strokeWidth="2" />
          <circle cx="32" cy="29" r="13" fill={p.skin} stroke="#141722" strokeWidth="2" />
          <path
            d="M19 28C19 19 25 14 32 14C39 14 45 19 45 28C43 23 39 21 32 21C25 21 21 23 19 28Z"
            fill={p.hair}
            stroke="#141722"
            strokeWidth="1.8"
          />
          {p.id === "theo" && (
            <rect x="20" y="19" width="24" height="4" rx="2" fill={p.accent} stroke="#141722" strokeWidth="1.4" />
          )}
          {p.id === "ziggy" && (
            <line x1="36" y1="12" x2="46" y2="18" stroke={p.accent} strokeWidth="3" strokeLinecap="round" />
          )}
          <circle cx="27" cy="30" r="1.8" fill="#141722" />
          <circle cx="37" cy="30" r="1.8" fill="#141722" />
          <path d="M28 36C30 38 34 38 36 36" stroke="#141722" strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function TutorPickerModal({
  open,
  onClose,
  selectedId,
  onSelect,
  onPreview,
}: {
  open: boolean;
  onClose: () => void;
  selectedId: TutorPersonaId;
  onSelect: (persona: TutorPersona) => void;
  onPreview?: (preset: VoicePresetId) => void;
}) {
  const { t } = useLocale();
  const [draft, setDraft] = useState<TutorPersonaId>(selectedId);

  if (!open) return null;

  const confirm = () => {
    const chosen = getTutorPersona(draft);
    const prefs = loadPrefs();
    savePrefs({
      ...prefs,
      tutorPersona: chosen.id,
      voicePreset: chosen.preset,
      ttsTier: "server",
      ttsTierSetByUser: true,
    });
    onSelect(chosen);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutor-picker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative w-full max-w-3xl rounded-3xl bg-card p-6 shadow-2xl sm:p-8"
        style={{ border: `1px solid ${TOKENS.border}` }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("tutor.close")}
          className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-ink-muted hover:bg-paper hover:text-ink"
        >
          <X className="size-4" aria-hidden />
        </button>

        <div className="mb-6 text-center">
          <h2 id="tutor-picker-title" className="font-display text-2xl font-bold text-ink">
            <span className="marker-swipe">{t("tutor.pickTitle")}</span>
          </h2>
          <p className="mt-1.5 text-sm text-ink-muted">{t("tutor.pickSubtitle")}</p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {TUTOR_PERSONAS.map((persona) => {
            const active = draft === persona.id;
            return (
              <div
                key={persona.id}
                role="button"
                tabIndex={0}
                onClick={() => setDraft(persona.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setDraft(persona.id);
                  }
                }}
                className="relative flex cursor-pointer flex-col items-center rounded-2xl p-3 text-center transition"
                style={{
                  background: active ? "#FEF9C3" : TOKENS.card,
                  border: active ? `2px solid ${TOKENS.ink}` : `1px solid ${TOKENS.border}`,
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDraft(persona.id);
                    onPreview?.(persona.preset);
                  }}
                  aria-label={`${t("voice.preview")} ${t(persona.nameKey)}`}
                  className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full text-ink-muted hover:bg-card hover:text-ink"
                >
                  <Volume2 className="size-3.5" aria-hidden />
                </button>
                <div className="mt-2">
                  <TutorAvatar id={persona.id} size={60} />
                </div>
                <p className="mt-2.5 text-sm font-bold text-ink">{t(persona.nameKey)}</p>
                <p className="mt-1 text-[11px] leading-snug text-ink-muted">{t(persona.vibeKey)}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-5 py-2 text-sm font-semibold text-ink transition hover:opacity-85"
            style={{ background: TOKENS.paper, border: `1px solid ${TOKENS.border}` }}
          >
            {t("tutor.close")}
          </button>
          <button
            type="button"
            onClick={confirm}
            className="rounded-full px-6 py-2 text-sm font-semibold transition hover:opacity-90"
            style={{ background: TOKENS.ink, color: TOKENS.paper }}
          >
            {t("tutor.continue")}
          </button>
        </div>
      </div>
    </div>
  );
}

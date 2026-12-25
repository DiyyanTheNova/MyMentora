// ---- Path: apps/web/src/lib/prefs.ts ----
// L-02: one of only two files allowed to touch localStorage. Non-sensitive prefs only — never tokens (S-35).
import { LIMITS, VoicePresetIdSchema } from "@tutor/shared";
import { z } from "zod";

const KEY = "mymentora.prefs.v1";

export const TutorPersonaIdSchema = z.enum(["theo", "nora", "lulu", "rocco", "ziggy", "miso"]);
export type TutorPersonaId = z.infer<typeof TutorPersonaIdSchema>;

export const PrefsSchema = z.object({
  uiLocale: z.enum(["en", "bn"]).default("en"),
  ttsTier: z.enum(["browser", "kokoro", "server"]).default("server"),
  ttsTierSetByUser: z.boolean().default(false),
  voicePreset: VoicePresetIdSchema.default("Kore"),
  tutorPersona: TutorPersonaIdSchema.default("lulu"),
  rate: z.number().min(LIMITS.TTS_RATE_MIN).max(LIMITS.TTS_RATE_MAX).default(1),
  voice: z.string().max(300).default(""),
  kokoroOptIn: z.boolean().default(false),
  voiceCommandsEnabled: z.boolean().default(false),
  uiSoundsEnabled: z.boolean().default(true),
});
export type Prefs = z.infer<typeof PrefsSchema>;
export const DEFAULT_PREFS: Prefs = PrefsSchema.parse({});

export function loadPrefs(): Prefs {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = PrefsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return DEFAULT_PREFS;
    const data = parsed.data;
    // Never auto-activate voice listening without an explicit click in the current session.
    const migrated: Prefs = {
      ...data,
      voiceCommandsEnabled: false,
      ...(data.ttsTier === "browser" && !data.ttsTierSetByUser
        ? { ttsTier: "server" as const, voicePreset: "Kore" as const }
        : {}),
    };
    return migrated;
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: Prefs): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode / quota: prefs just won't persist */
  }
}

// ---- Path: packages/shared/src/schemas/voice.ts ----
import { z } from "zod";

export const BrowserVoicePresetSchema = z.literal("browser_auto");
export type BrowserVoicePreset = z.infer<typeof BrowserVoicePresetSchema>;

export const KokoroVoicePresetSchema = z.enum([
  "kokoro_heart",
  "kokoro_bella",
  "kokoro_emma",
  "kokoro_michael",
  "kokoro_adam",
]);
export type KokoroVoicePreset = z.infer<typeof KokoroVoicePresetSchema>;

export const GeminiVoicePresetSchema = z.enum([
  "Kore",
  "Aoede",
  "Puck",
  "Charon",
  "Fenrir",
  "Leda",
]);
export type GeminiVoicePreset = z.infer<typeof GeminiVoicePresetSchema>;

export const VoicePresetIdSchema = z.enum([
  "browser_auto",
  "kokoro_heart",
  "kokoro_bella",
  "kokoro_emma",
  "kokoro_michael",
  "kokoro_adam",
  "Kore",
  "Aoede",
  "Puck",
  "Charon",
  "Fenrir",
  "Leda",
]);
export type VoicePresetId = z.infer<typeof VoicePresetIdSchema>;

export type VoiceTierId = "browser" | "kokoro" | "server";

export type VoicePresetMeta = {
  id: VoicePresetId;
  tier: VoiceTierId;
  label: string;
  kokoroVoiceId?: "af_heart" | "af_bella" | "bf_emma" | "am_michael" | "am_adam";
  geminiVoiceName?: GeminiVoicePreset;
};

export const VOICE_PRESETS: readonly VoicePresetMeta[] = [
  { id: "browser_auto", tier: "browser", label: "Auto · Best OS voice" },
  { id: "kokoro_heart", tier: "kokoro", label: "Heart · Warm Mentor", kokoroVoiceId: "af_heart" },
  { id: "kokoro_bella", tier: "kokoro", label: "Bella · Expressive", kokoroVoiceId: "af_bella" },
  { id: "kokoro_emma", tier: "kokoro", label: "Emma · British Studio", kokoroVoiceId: "bf_emma" },
  { id: "kokoro_michael", tier: "kokoro", label: "Michael · Clear Tutor", kokoroVoiceId: "am_michael" },
  { id: "kokoro_adam", tier: "kokoro", label: "Adam · Deep Professor", kokoroVoiceId: "am_adam" },
  { id: "Kore", tier: "server", label: "Kore · Crisp Teacher", geminiVoiceName: "Kore" },
  { id: "Aoede", tier: "server", label: "Aoede · Warm Storyteller", geminiVoiceName: "Aoede" },
  { id: "Puck", tier: "server", label: "Puck · Energetic Coach", geminiVoiceName: "Puck" },
  { id: "Charon", tier: "server", label: "Charon · Calm Lecturer", geminiVoiceName: "Charon" },
  { id: "Fenrir", tier: "server", label: "Fenrir · Bold Narrator", geminiVoiceName: "Fenrir" },
  { id: "Leda", tier: "server", label: "Leda · Soft Explainer", geminiVoiceName: "Leda" },
] as const;

export function getVoicePresetMeta(id: VoicePresetId): VoicePresetMeta {
  return VOICE_PRESETS.find((v) => v.id === id) ?? VOICE_PRESETS[0]!;
}

// ---- Path: apps/web/src/lib/tts/types.ts ----
import type { Language, TtsRequest } from "@tutor/shared";

export type TtsRef = TtsRequest["ref"];
export type TierName = "browser" | "kokoro" | "server" | "caption";
export type TierPref = "browser" | "kokoro" | "server";
export type TierCaps = { browser: boolean; kokoro: boolean; server: boolean };

export type SpeechItem = { lessonId: string; lang: Language; text: string; ref: TtsRef };

export type DriverEvents = {
  /** Audible / running. */
  start(): void;
  /** Monotonic 0..1 (the controller clamps). */
  progress(p: number): void;
  end(): void;
  error(): void;
};

export interface SpeechDriver {
  readonly tier: TierName;
  /** A driver that has not called start() within this long is skipped for the step (§4.5). */
  readonly startTimeoutMs: number;
  canSpeak(lang: Language): boolean;
  speak(item: SpeechItem, rate: number, ev: DriverEvents): void;
  pause?(): void;
  resume?(): void;
  /** Idempotent. After cancel() the driver must not call any event callback. */
  cancel(): void;
}

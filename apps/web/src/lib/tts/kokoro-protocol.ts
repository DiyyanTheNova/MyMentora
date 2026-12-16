// ---- Path: apps/web/src/lib/tts/kokoro-protocol.ts ----
export type KokoroVoiceId = "af_heart" | "af_bella" | "bf_emma" | "am_michael" | "am_adam";

export type KokoroIn =
  | { type: "init" }
  | { type: "synth"; id: number; text: string; speed: number; voice?: KokoroVoiceId };

export type KokoroOut =
  | { type: "ready" }
  | { type: "audio"; id: number; blob: Blob }
  | { type: "error"; id?: number };

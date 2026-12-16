// ---- Path: apps/web/test/voice-commands.test.ts ----
import { GeminiVoicePresetSchema, TtsRequestSchema, VoicePresetIdSchema } from "@tutor/shared";
import { describe, expect, it } from "vitest";
import { parseTypedPlaybackCommand, parseVoiceCommand } from "../src/lib/playback/voice-commands";
import { rankBrowserVoices } from "../src/lib/tts/browser-driver";

describe("parseVoiceCommand", () => {
  it("parses English classroom commands", () => {
    expect(parseVoiceCommand("Raise hand")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("Excuse me, I have a question!")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("pause")).toEqual({ type: "PAUSE" });
    expect(parseVoiceCommand("Please stop")).toEqual({ type: "PAUSE" });
    expect(parseVoiceCommand("resume")).toEqual({ type: "RESUME" });
    expect(parseVoiceCommand("continue please")).toEqual({ type: "RESUME" });
    expect(parseVoiceCommand("next slide")).toEqual({ type: "NEXT_SLIDE" });
    expect(parseVoiceCommand("next")).toEqual({ type: "NEXT_SLIDE" });
    expect(parseVoiceCommand("previous slide")).toEqual({ type: "PREV_SLIDE" });
    expect(parseVoiceCommand("previous")).toEqual({ type: "PREV_SLIDE" });
    expect(parseVoiceCommand("back")).toEqual({ type: "PREV_SLIDE" });
    expect(parseVoiceCommand("quiet")).toEqual({ type: "MUTE" });
    expect(parseVoiceCommand("start")).toEqual({ type: "RESUME" });
    expect(parseVoiceCommand("repeat")).toEqual({ type: "REPEAT" });
    expect(parseVoiceCommand("say again")).toEqual({ type: "REPEAT" });
    expect(parseVoiceCommand("explain simpler")).toEqual({ type: "EXPLAIN_SIMPLER" });
  });

  it("parses short typed playback commands strictly without intercepting real questions", () => {
    expect(parseTypedPlaybackCommand("next")).toEqual({ type: "NEXT_SLIDE" });
    expect(parseTypedPlaybackCommand("back")).toEqual({ type: "PREV_SLIDE" });
    expect(parseTypedPlaybackCommand("pause")).toEqual({ type: "PAUSE" });
    expect(parseTypedPlaybackCommand("থামো")).toEqual({ type: "PAUSE" });
    expect(parseTypedPlaybackCommand("Why did we start at 4?")).toBeNull();
    expect(parseTypedPlaybackCommand("What is the next denominator?")).toBeNull();
  });

  it("parses Bangla classroom commands and natural spoken variants", () => {
    expect(parseVoiceCommand("হাত তুলুন")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("হাত তোলো")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("হাত তুলো")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("প্রশ্ন আছে।")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("একটু থামো প্রশ্ন আছে")).toEqual({ type: "RAISE_HAND" });
    expect(parseVoiceCommand("থামো")).toEqual({ type: "PAUSE" });
    expect(parseVoiceCommand("থামাও")).toEqual({ type: "PAUSE" });
    expect(parseVoiceCommand("বিরতি")).toEqual({ type: "PAUSE" });
    expect(parseVoiceCommand("চালু করো")).toEqual({ type: "RESUME" });
    expect(parseVoiceCommand("শুরু করো")).toEqual({ type: "RESUME" });
    expect(parseVoiceCommand("চলো")).toEqual({ type: "RESUME" });
    expect(parseVoiceCommand("পরের স্লাইড")).toEqual({ type: "NEXT_SLIDE" });
    expect(parseVoiceCommand("পরের পেজ")).toEqual({ type: "NEXT_SLIDE" });
    expect(parseVoiceCommand("আগের স্লাইড")).toEqual({ type: "PREV_SLIDE" });
    expect(parseVoiceCommand("পিছনে যাও")).toEqual({ type: "PREV_SLIDE" });
    expect(parseVoiceCommand("আবার বলো")).toEqual({ type: "REPEAT" });
    expect(parseVoiceCommand("রিপিট")).toEqual({ type: "REPEAT" });
    expect(parseVoiceCommand("সহজ করে বলো")).toEqual({ type: "EXPLAIN_SIMPLER" });
    expect(parseVoiceCommand("সহজ করে বুঝাও")).toEqual({ type: "EXPLAIN_SIMPLER" });
  });

  it("returns null for empty or unrelated speech", () => {
    expect(parseVoiceCommand("")).toBeNull();
    expect(parseVoiceCommand("   ")).toBeNull();
    expect(parseVoiceCommand("the weather is nice today")).toBeNull();
  });
});

describe("Voice preset validation", () => {
  it("accepts all curated presets across the 3 tiers", () => {
    for (const id of [
      "browser_auto",
      "kokoro_heart",
      "kokoro_bella",
      "kokoro_adam",
      "kokoro_emma",
      "kokoro_michael",
      "Kore",
      "Aoede",
      "Puck",
      "Charon",
      "Fenrir",
      "Leda",
    ]) {
      expect(VoicePresetIdSchema.safeParse(id).success).toBe(true);
    }
    expect(VoicePresetIdSchema.safeParse("arbitrary_voice").success).toBe(false);
  });

  it("restricts /v1/tts voice_preset to allowlisted Gemini voices only", () => {
    expect(GeminiVoicePresetSchema.safeParse("Kore").success).toBe(true);
    expect(GeminiVoicePresetSchema.safeParse("Leda").success).toBe(true);
    expect(GeminiVoicePresetSchema.safeParse("kokoro_heart").success).toBe(false);

    const validReq = TtsRequestSchema.safeParse({
      lesson_id: "11111111-1111-4111-8111-111111111111",
      language: "en",
      voice_preset: "Aoede",
      ref: { kind: "bridge", key: "hand_ack" },
    });
    expect(validReq.success).toBe(true);

    const invalidReq = TtsRequestSchema.safeParse({
      lesson_id: "11111111-1111-4111-8111-111111111111",
      language: "en",
      voice_preset: "unknown_voice",
      ref: { kind: "bridge", key: "hand_ack" },
    });
    expect(invalidReq.success).toBe(false);
  });

  it("deduplicates browser voices, drops undefined names, and ranks Natural/Google voices first", () => {
    const rankedEn = rankBrowserVoices(
      [
        { voiceURI: "ms-david", name: "Microsoft David - English (United States)", lang: "en-US", default: true },
        { voiceURI: "ms-david", name: "Microsoft David - English (United States)", lang: "en-US", default: true },
        { voiceURI: "bad", name: "undefined", lang: "en-US" },
        { voiceURI: "google-en", name: "Google US English", lang: "en-US" },
        { voiceURI: "ms-aria", name: "Microsoft Aria Online (Natural) - English (United States)", lang: "en-US" },
        { voiceURI: "ms-zira", name: "Microsoft Zira Desktop", lang: "en-US" },
      ],
      "en",
    );
    expect(rankedEn.map((v) => v.voiceURI)).toEqual(["ms-aria", "google-en", "ms-david", "ms-zira"]);

    const rankedBn = rankBrowserVoices(
      [
        { voiceURI: "ms-bn-legacy", name: "Legacy Bangla", lang: "bn-IN" },
        { voiceURI: "ms-nabanita", name: "Microsoft Nabanita Online (Natural) - Bengali (Bangladesh)", lang: "bn-BD" },
      ],
      "bn",
    );
    expect(rankedBn.map((v) => v.voiceURI)).toEqual(["ms-nabanita", "ms-bn-legacy"]);
  });
});

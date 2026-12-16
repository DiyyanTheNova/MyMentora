// ---- Path: apps/web/src/lib/playback/voice-commands.ts ----

export type VoiceCommandIntent =
  | { type: "RAISE_HAND" }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "MUTE" }
  | { type: "NEXT_SLIDE" }
  | { type: "PREV_SLIDE" }
  | { type: "REPEAT" }
  | { type: "EXPLAIN_SIMPLER" }
  | { type: "FULLSCREEN" }
  | { type: "EXTEND" };

// Multi-word / higher-specificity intents come before single-word triggers so
// e.g. "একটু থামো প্রশ্ন আছে" resolves to RAISE_HAND instead of PAUSE.
const RULES: ReadonlyArray<{ intent: VoiceCommandIntent; phrases: readonly string[] }> = [
  {
    intent: { type: "RAISE_HAND" },
    phrases: [
      "raise my hand",
      "raise hand",
      "excuse me",
      "question",
      "একটু থামো প্রশ্ন আছে",
      "প্রশ্ন আছে",
      "হাত তুলুন",
      "হাত তোলো",
      "হাত তুলো",
      "প্রশ্ন",
    ],
  },
  {
    intent: { type: "EXPLAIN_SIMPLER" },
    phrases: [
      "explain simpler",
      "make it simpler",
      "simpler",
      "সহজ করে বলো",
      "সহজ করে বলুন",
      "সহজ করে বুঝাও",
      "সহজ করে বোঝাও",
    ],
  },
  {
    intent: { type: "NEXT_SLIDE" },
    phrases: ["next slide", "go next", "next", "পরের স্লাইড", "পরের পেজ", "সামনে যাও"],
  },
  {
    intent: { type: "PREV_SLIDE" },
    phrases: [
      "previous slide",
      "prev slide",
      "last slide",
      "go back",
      "previous",
      "back",
      "আগের স্লাইড",
      "আগের পেজ",
      "পিছনে যাও",
    ],
  },
  {
    intent: { type: "FULLSCREEN" },
    phrases: ["fullscreen", "full screen", "ফুলস্ক্রিন"],
  },
  {
    intent: { type: "EXTEND" },
    phrases: ["extend", "more slides", "add slide", "আরও দেখাও", "আরও স্লাইড"],
  },
  {
    intent: { type: "REPEAT" },
    phrases: ["say that again", "say again", "repeat", "আবার বলো", "আবার বলুন", "রিপিট"],
  },
  {
    intent: { type: "MUTE" },
    phrases: ["quiet", "mute", "be quiet", "চুপ", "নিঃশব্দ"],
  },
  {
    intent: { type: "PAUSE" },
    phrases: ["pause", "stop", "wait", "থামাও", "থামুন", "থামো", "থাম", "বিরতি", "পজ"],
  },
  {
    intent: { type: "RESUME" },
    phrases: ["resume", "continue", "play", "start", "চালু করো", "চালু করুন", "শুরু করো", "শুরু করুন", "আবার চালু", "চলো"],
  },
];

function normalizeTranscript(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[.!?,।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isAsciiWord(phrase: string): boolean {
  return /^[a-z0-9 ]+$/.test(phrase);
}

function matchesPhrase(clean: string, phrase: string): boolean {
  if (clean === phrase) return true;
  if (isAsciiWord(phrase) && !phrase.includes(" ")) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(clean);
  }
  return clean.includes(phrase);
}

export function parseVoiceCommand(transcript: string): VoiceCommandIntent | null {
  const clean = normalizeTranscript(transcript);
  if (!clean) return null;

  for (const rule of RULES) {
    for (const phrase of rule.phrases) {
      if (matchesPhrase(clean, phrase)) {
        return rule.intent;
      }
    }
  }
  return null;
}

const TYPED_EXACT_TRIGGERS: ReadonlyArray<{ intent: VoiceCommandIntent; phrases: readonly string[] }> = [
  {
    intent: { type: "NEXT_SLIDE" },
    phrases: ["next", "next slide", "go next", "পরের স্লাইড", "পরের পেজ", "সামনে যাও"],
  },
  {
    intent: { type: "PREV_SLIDE" },
    phrases: ["back", "previous", "prev", "previous slide", "prev slide", "আগের স্লাইড", "আগের পেজ", "পিছনে যাও"],
  },
  {
    intent: { type: "PAUSE" },
    phrases: ["pause", "stop", "wait", "থামো", "থামাও", "থামুন", "বিরতি", "পজ"],
  },
  {
    intent: { type: "RESUME" },
    phrases: ["resume", "continue", "play", "start", "চালু করো", "চালু করুন", "শুরু করো", "চলো"],
  },
  {
    intent: { type: "FULLSCREEN" },
    phrases: ["fullscreen", "full screen", "ফুলস্ক্রিন"],
  },
  {
    intent: { type: "EXTEND" },
    phrases: ["extend", "more slides", "add slide", "আরও দেখাও", "আরও স্লাইড"],
  },
  {
    intent: { type: "REPEAT" },
    phrases: ["repeat", "say again", "আবার বলো", "আবার বলুন", "রিপিট"],
  },
  {
    intent: { type: "MUTE" },
    phrases: ["quiet", "mute", "unmute", "চুপ", "নিঃশব্দ"],
  },
];

/** Strict typed-command matcher for the Q&A text input so genuine multi-word questions go to the tutor. */
export function parseTypedPlaybackCommand(raw: string): VoiceCommandIntent | null {
  const clean = normalizeTranscript(raw);
  if (!clean || clean.length > 32) return null;
  for (const rule of TYPED_EXACT_TRIGGERS) {
    if (rule.phrases.includes(clean)) return rule.intent;
  }
  return null;
}

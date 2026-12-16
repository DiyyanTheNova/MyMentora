// ---- Path: /packages/shared/src/bridge-phrases.ts ----
import type { BridgeKey, Language } from "./schemas/common";

/**
 * Fixed tutor phrases. No LLM calls. Bangla script prose + English STEM terms (D10);
 * never romanized Latin-script Bangla.
 */
export const BRIDGE_PHRASES: Record<Language, Record<BridgeKey, string>> = {
  bn: {
    hand_ack: "হ্যাঁ, বলো। আমি শুনছি।",
    resume: "ঠিক আছে, আমরা আবার পড়ায় ফিরে যাই।",
    still_there: "তুমি কি এখনও আছো? সময় নাও, আমি অপেক্ষা করছি।",
    reveal_confirm: "পুরো সমাধান দেখতে চাও? নিশ্চিত হলে নিশ্চিত করো।",
  },
  en: {
    hand_ack: "Yes, go ahead. I'm listening.",
    resume: "Alright, let's get back to the lesson.",
    still_there: "Still there? Take your time, I'll wait.",
    reveal_confirm: "Do you want to see the full solution? Please confirm.",
  },
  banglish: {
    hand_ack: "হ্যাঁ, তোমার question বলো। আমি শুনছি।",
    resume: "ঠিক আছে, চলো lesson-এ ফিরে যাই।",
    still_there: "তুমি কি এখনও আছো? Take your time, আমি অপেক্ষা করছি।",
    reveal_confirm: "পুরো solution দেখতে চাও? Confirm করলে আমি দেখাব।",
  },
};

export function bridgePhrase(language: Language, key: BridgeKey): string {
  return BRIDGE_PHRASES[language][key];
}

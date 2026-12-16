// ---- Path: apps/web/src/lib/tts/bridge.ts ----
// Bridge phrases (hand_ack / resume / still_there / reveal_confirm). No LLM calls. Prefers the shared table
// when @tutor/shared exports BRIDGE_PHRASES; otherwise uses the local fallback below.
import * as shared from "@tutor/shared";
import type { Language } from "@tutor/shared";
import type { BridgeKeySchema } from "@tutor/shared";
import type { z } from "zod";

export type BridgeKey = z.infer<typeof BridgeKeySchema>;

const FALLBACK: Record<Language, Record<BridgeKey, string>> = {
  en: {
    hand_ack: "Sure — go ahead.",
    resume: "Okay, let's get back to the lesson.",
    still_there: "Are you still there?",
    reveal_confirm: "Do you want me to show the full solution?",
  },
  bn: {
    hand_ack: "ঠিক আছে, বলো।",
    resume: "চলো, পাঠে ফিরে যাই।",
    still_there: "তুমি কি আছো?",
    reveal_confirm: "পুরো সমাধানটা কি দেখাব?",
  },
  banglish: {
    hand_ack: "ঠিক আছে, বলো।",
    resume: "চলো, পাঠে ফিরে যাই।",
    still_there: "তুমি কি আছো?",
    reveal_confirm: "পুরো সমাধানটা কি দেখাব?",
  },
};

function fromShared(lang: Language, key: BridgeKey): string | null {
  const table = (shared as unknown as Record<string, unknown>)["BRIDGE_PHRASES"];
  if (typeof table !== "object" || table === null) return null;
  const perLang = (table as Record<string, unknown>)[lang];
  if (typeof perLang !== "object" || perLang === null) return null;
  const v = (perLang as Record<string, unknown>)[key];
  return typeof v === "string" ? v : null;
}

export function bridgeText(lang: Language, key: BridgeKey): string {
  return fromShared(lang, key) ?? FALLBACK[lang][key];
}

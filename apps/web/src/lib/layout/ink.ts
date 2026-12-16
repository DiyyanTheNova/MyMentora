// ---- Path: apps/web/src/lib/layout/ink.ts ----
import { TOKENS } from "@tutor/shared";

export type Ink3 = "charcoal" | "coral" | "emerald";

/** D9: colour is derived from the enum, never from the model. */
export function inkColor(ink: Ink3): string {
  switch (ink) {
    case "coral":
      return TOKENS.coral;
    case "emerald":
      return TOKENS.emerald;
    default:
      return TOKENS.ink;
  }
}

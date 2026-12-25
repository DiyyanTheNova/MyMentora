// ---- Path: /packages/shared/src/design-tokens.ts ----
import type { Ink } from "./schemas/common";

export const TOKENS = {
  paper: "#F6F0E4",
  dotGrid: "#DDD3C0",
  dotSpacingPx: 22,
  card: "#FBF8F1",
  surfaceMuted: "#EFE7D8",
  border: "#DFD5C3",
  ink: "#141722",
  inkMuted: "#5D616E",
  coral: "#D9534F",
  emerald: "#1E8E5A",
  marker: "#FDE047",
  amber: "#F59E0B", // RESERVED: Raise Hand CTA only
} as const;

/** `write_text` / `render_latex` style -> ink color. The model never picks colors (D9). */
export const STYLE_INK = {
  heading: TOKENS.ink,
  body: TOKENS.ink,
  handwritten_note: TOKENS.inkMuted,
  problem_setup: TOKENS.coral,
  exam_trap: TOKENS.coral,
  final_answer: TOKENS.emerald,
  plain: TOKENS.ink,
} as const;

/** Diagram ink enum -> color. */
export const INK_COLOR: Record<Ink, string> = {
  charcoal: TOKENS.ink,
  coral: TOKENS.coral,
  emerald: TOKENS.emerald,
  muted: TOKENS.inkMuted,
};

// ---- Path: /packages/shared/src/utils/tokens.ts ----
/** Pure, script-aware token estimate. ASCII ≈ 4 chars/token; Bangla & other non-ASCII ≈ 1.5 chars/token. */
export function estimateTokens(s: string): number {
  let ascii = 0;
  let other = 0;
  for (const ch of s) {
    if (ch.charCodeAt(0) < 128) ascii += 1;
    else other += 1;
  }
  return Math.ceil(ascii / 4 + other / 1.5);
}

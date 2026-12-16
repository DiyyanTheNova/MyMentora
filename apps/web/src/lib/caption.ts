// ---- Path: apps/web/src/lib/caption.ts ----
/** Word-highlight split of a caption by playback progress (0..1). Rounds up to the end of the current word. */
export function splitCaption(text: string, progress: number): { spoken: string; rest: string } {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  if (p >= 1) return { spoken: text, rest: "" };
  if (p <= 0) return { spoken: "", rest: text };
  let i = Math.floor(text.length * p);
  while (i < text.length && !/\s/.test(text.charAt(i))) i += 1;
  return { spoken: text.slice(0, i), rest: text.slice(i) };
}

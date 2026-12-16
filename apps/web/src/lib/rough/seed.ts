// ---- Path: apps/web/src/lib/rough/seed.ts ----
// D8: all randomness is derived from ids. No unseeded RNG anywhere in this folder (L-10).

/** FNV-1a 32-bit. Deterministic; never uses unseeded RNG (D8). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Rough.js treats seed 0 as "random", so the seed is always >= 1. */
export function seedFromId(id: string, salt = ""): number {
  const key = salt ? `${id}|${salt}` : id;
  return (hashString(key) % 2147483646) + 1;
}

/** mulberry32: tiny deterministic PRNG returning floats in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

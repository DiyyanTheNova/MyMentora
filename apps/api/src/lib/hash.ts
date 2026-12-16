// ---- Path: /apps/api/src/lib/hash.ts ----
import { createHash } from "node:crypto";

export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Stable hash of ordered parts (NUL-separated so ["a","bc"] ≠ ["ab","c"]). */
export function stableHash(...parts: Array<string | number>): string {
  return sha256Hex(parts.map(String).join("\u0000"));
}

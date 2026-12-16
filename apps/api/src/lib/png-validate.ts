// ---- Path: /apps/api/src/lib/png-validate.ts ----
import sharp from "sharp";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export interface PngLimits {
  maxBytes: number;
  minDim: number;
  maxDim: number;
}

export type PngCheck =
  | { ok: true; width: number; height: number }
  | { ok: false; reason: "too_large" | "not_png" | "truncated" | "bad_dimensions" };

/** S-27: magic bytes + IHDR dimensions, checked BEFORE any decoder touches the bytes. */
export function inspectPng(buf: Buffer, limits: PngLimits): PngCheck {
  if (buf.length > limits.maxBytes) return { ok: false, reason: "too_large" };
  if (buf.length < 33) return { ok: false, reason: "truncated" };
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) return { ok: false, reason: "not_png" };
  if (buf.toString("ascii", 12, 16) !== "IHDR") return { ok: false, reason: "not_png" };
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width < limits.minDim || height < limits.minDim || width > limits.maxDim || height > limits.maxDim) {
    return { ok: false, reason: "bad_dimensions" };
  }
  return { ok: true, width, height };
}

/**
 * S-27 / D22: re-encode (drops ancillary chunks and metadata) and downscale for the vision model.
 * The result lives in memory only. Throws if sharp cannot decode it.
 */
export async function reencodePng(
  buf: Buffer,
  maxEdge = 1568,
): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(buf, { limitInputPixels: 2400 * 2400 * 2, failOn: "error" })
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .png({ compressionLevel: 6 })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

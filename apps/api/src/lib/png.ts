// ---- Path: /apps/api/src/lib/png.ts ----
export const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function isPng(buf: Uint8Array): boolean {
  if (buf.length < 8) return false;
  for (let i = 0; i < 8; i++) if (buf[i] !== PNG_MAGIC[i]) return false;
  return true;
}

/** Reads width/height from the IHDR chunk without decoding. Returns null if not a well-formed PNG header. */
export function readPngDimensions(buf: Uint8Array): { width: number; height: number } | null {
  if (!isPng(buf) || buf.length < 24) return null;
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (b.toString("latin1", 12, 16) !== "IHDR") return null;
  const width = b.readUInt32BE(16);
  const height = b.readUInt32BE(20);
  if (width < 1 || height < 1) return null;
  return { width, height };
}

/** Downscale (never upscale) so the long edge ≤ maxLongEdge; re-encodes, which also drops metadata/trailing data. */
export async function downscalePng(buf: Uint8Array, maxLongEdge: number): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  return sharp(buf, { limitInputPixels: 40_000_000 })
    .resize({ width: maxLongEdge, height: maxLongEdge, fit: "inside", withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

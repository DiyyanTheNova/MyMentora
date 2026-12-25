// ---- Path: apps/web/src/components/whiteboard/slots/IllustrationSlot.tsx ----
import { TOKENS } from "@tutor/shared";
import { SketchableDemoSvg } from "../SketchableDemoSvg";

const LOCAL_DEMO_SVG_RE = /^\/demos\/[a-z0-9-]+\.svg$/;
const SAFE_RASTER_RE = /^(?:\/(?!\/)[^?#]+\.(?:png|webp|jpe?g)|data:image\/(?:png|webp|jpeg);base64,)/i;

export type IllustrationSlotProps = {
  src: string;
  subject: string;
  caption?: string | undefined;
};

/**
 * Renders a local `/demos/*.svg` illustration as live-sketchable inline SVG (zero raw-HTML injection),
 * falling back to `<img>` for safe raster images. Strictly honors `img-src 'self' data: blob:` CSP.
 */
export function IllustrationSlot({ src, subject, caption }: IllustrationSlotProps) {
  const isDemoSvg = LOCAL_DEMO_SVG_RE.test(src);
  const isSafeRaster = SAFE_RASTER_RE.test(src);
  if (!isDemoSvg && !isSafeRaster) return null;

  return (
    <figure
      className="mb-4 overflow-hidden rounded-xl p-2.5"
      style={{ background: TOKENS.paper, border: `1px solid ${TOKENS.border}` }}
    >
      {isDemoSvg ? (
        <SketchableDemoSvg src={src} alt={caption ?? subject} />
      ) : (
        <img
          src={src}
          alt={caption ?? subject}
          className="mx-auto max-h-48 w-full object-contain"
          loading="lazy"
        />
      )}
      {caption && (
        <figcaption className="mt-1.5 text-center text-xs text-ink-muted">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

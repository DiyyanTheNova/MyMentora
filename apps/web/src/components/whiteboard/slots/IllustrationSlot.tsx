// ---- Path: apps/web/src/components/whiteboard/slots/IllustrationSlot.tsx ----
import { TOKENS } from "@tutor/shared";

const LOCAL_DEMO_SVG_RE = /^\/demos\/[a-z0-9-]+\.svg$/;

export type IllustrationSlotProps = {
  src: string;
  subject: string;
  caption?: string | undefined;
};

/**
 * Renders a local `/demos/*.svg` illustration inside a framed warm-paper card.
 * Rejects any external or non-SVG URL to uphold strict `img-src 'self'` CSP.
 */
export function IllustrationSlot({ src, subject, caption }: IllustrationSlotProps) {
  if (!LOCAL_DEMO_SVG_RE.test(src)) return null;

  return (
    <figure
      className="mb-4 overflow-hidden rounded-xl p-2.5"
      style={{ background: "#FAF7F2", border: `1px solid ${TOKENS.border}` }}
    >
      <img
        src={src}
        alt={caption ?? subject}
        className="mx-auto max-h-48 w-full object-contain"
        loading="lazy"
      />
      {caption && (
        <figcaption className="mt-1.5 text-center text-xs text-ink-muted">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}

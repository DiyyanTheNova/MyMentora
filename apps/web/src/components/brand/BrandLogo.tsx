// ---- Path: apps/web/src/components/brand/BrandLogo.tsx ----
// Swap the <MarkIcon /> body for your final SVG once. Sizes are fixed so CLS stays 0.
import { cn } from "@/lib/utils/cn";
import { t } from "@/lib/i18n";

export type BrandLogoSize = "sm" | "md" | "lg";
export type BrandLogoVariant = "full" | "mark" | "wordmark";

type Props = {
  size?: BrandLogoSize;
  variant?: BrandLogoVariant;
  className?: string;
};

// Fixed pixel boxes: the icon slot and the wordmark slot never change size when fonts load.
const DIMS: Record<BrandLogoSize, { icon: number; wordW: number; wordH: number; text: string }> = {
  sm: { icon: 28, wordW: 112, wordH: 28, text: "text-[18px]" },
  md: { icon: 36, wordW: 140, wordH: 36, text: "text-[23px]" },
  lg: { icon: 52, wordW: 204, wordH: 52, text: "text-[34px]" },
};

function MarkIcon({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 100 100" fill="none" aria-hidden="true" focusable="false">
      <g fill="#C95D3B">
        {/* Top vertical dumbbell */}
        <circle cx="50" cy="14" r="7.2" />
        <circle cx="50" cy="30" r="7.2" />
        <path d="M44.4 18.2 Q46.6 22 44.4 25.8 L55.6 25.8 Q53.4 22 55.6 18.2 Z" />

        {/* Bottom vertical dumbbell */}
        <circle cx="50" cy="70" r="7.2" />
        <circle cx="50" cy="86" r="7.2" />
        <path d="M44.4 74.2 Q46.6 78 44.4 81.8 L55.6 81.8 Q53.4 78 55.6 74.2 Z" />

        {/* Center connected cross-lattice nodes */}
        <circle cx="14" cy="50" r="7.2" />
        <circle cx="32" cy="32" r="7.2" />
        <circle cx="32" cy="50" r="7.2" />
        <circle cx="32" cy="68" r="7.2" />
        <circle cx="50" cy="50" r="7.2" />
        <circle cx="68" cy="32" r="7.2" />
        <circle cx="68" cy="50" r="7.2" />
        <circle cx="68" cy="68" r="7.2" />
        <circle cx="86" cy="50" r="7.2" />

        {/* Horizontal metaball bridges along y=50 */}
        <path d="M18.5 44.4 Q23 46.8 27.5 44.4 L27.5 55.6 Q23 53.2 18.5 55.6 Z" />
        <path d="M36.5 44.4 Q41 46.8 45.5 44.4 L45.5 55.6 Q41 53.2 36.5 55.6 Z" />
        <path d="M54.5 44.4 Q59 46.8 63.5 44.4 L63.5 55.6 Q59 53.2 54.5 55.6 Z" />
        <path d="M72.5 44.4 Q77 46.8 81.5 44.4 L81.5 55.6 Q77 53.2 72.5 55.6 Z" />

        {/* Vertical metaball bridges at x=32 and x=68 */}
        <path d="M26.4 36.5 Q28.8 41 26.4 45.5 L37.6 45.5 Q35.2 41 37.6 36.5 Z" />
        <path d="M26.4 54.5 Q28.8 59 26.4 63.5 L37.6 63.5 Q35.2 59 37.6 54.5 Z" />
        <path d="M62.4 36.5 Q64.8 41 62.4 45.5 L73.6 45.5 Q71.2 41 73.6 36.5 Z" />
        <path d="M62.4 54.5 Q64.8 59 62.4 63.5 L73.6 63.5 Q71.2 59 73.6 54.5 Z" />
      </g>
    </svg>
  );
}

export function BrandLogo({ size = "md", variant = "full", className }: Props) {
  const d = DIMS[size];
  const name = t("brand.name");

  return (
    <span
      className={cn("inline-flex items-center gap-2 align-middle", className)}
      role={variant === "mark" ? "img" : undefined}
      aria-label={variant === "mark" ? name : undefined}
    >
      {variant !== "wordmark" && (
        <span
          className="inline-flex shrink-0 items-center justify-center"
          style={{ width: d.icon, height: d.icon }}
        >
          <MarkIcon px={d.icon} />
        </span>
      )}
      {variant !== "mark" && (
        <span
          className={cn(
            "inline-block overflow-hidden whitespace-nowrap font-display font-bold leading-none tracking-tight text-ink",
            d.text,
          )}
          style={{ width: d.wordW, height: d.wordH, lineHeight: `${d.wordH}px` }}
        >
          {name}
        </span>
      )}
    </span>
  );
}

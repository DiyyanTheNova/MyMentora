// ---- Path: apps/web/src/components/ui/NotebookCard.tsx ----
import type { ReactNode } from "react";
import { cn } from "@/lib/utils/cn";

type Props = {
  children: ReactNode;
  className?: string;
  contentClassName?: string;
};

/** Crisp ink border, hard offset shadow, yellow notebook spine with punched holes. */
export function NotebookCard({ children, className, contentClassName }: Props) {
  return (
    <div
      className={cn(
        "relative rounded-xl border-2 border-ink bg-card shadow-[6px_6px_0_0_var(--color-ink)]",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 flex w-7 flex-col justify-evenly rounded-l-[9px] border-r-2 border-ink bg-marker py-4 sm:w-9"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="mx-auto block size-2.5 rounded-full border-2 border-ink bg-paper" />
        ))}
      </div>
      <div className={cn("py-6 pl-11 pr-5 sm:py-8 sm:pl-16 sm:pr-8", contentClassName)}>{children}</div>
    </div>
  );
}

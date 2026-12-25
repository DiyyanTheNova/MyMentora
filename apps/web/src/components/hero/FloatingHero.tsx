// ---- Path: apps/web/src/components/hero/FloatingHero.tsx ----
"use client";

import { LogOut, User as UserIcon } from "lucide-react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { useRipple } from "@/components/ripple/WaterRippleProvider";
import { LocaleSwitcher } from "@/components/ui/LocaleSwitcher";
import { UiSoundToggle } from "@/components/ui/UiSoundToggle";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { ApiWarmup } from "./ApiWarmup";
import { BendingGridCanvas } from "./BendingGridCanvas";
import { FloatingDoodles } from "./FloatingDoodles";

const TILT_SPRING = { stiffness: 180, damping: 24, mass: 0.5 } as const;

export function FloatingHero() {
  const { locale, t } = useLocale();
  const { user, isAnonymous, loading: authLoading, signOut } = useAuthSession({ autoGuest: false });
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const reduceMotion = useReducedMotion();
  const { trigger } = useRipple();
  const [mounted, setMounted] = useState(false);
  const signedInAccount = !authLoading && user && !isAnonymous;

  const tiltX = useMotionValue(0);
  const tiltY = useMotionValue(0);
  const smoothTiltX = useSpring(tiltX, TILT_SPRING);
  const smoothTiltY = useSpring(tiltY, TILT_SPRING);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const onMove = (e: PointerEvent) => {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      tiltY.set(nx * 4);
      tiltX.set(-ny * 4);
    };
    const onLeave = () => {
      tiltX.set(0);
      tiltY.set(0);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, [reduceMotion, tiltX, tiltY]);

  const interactiveMotion = mounted && !reduceMotion;

  return (
    <div
      id="top"
      ref={viewportRef}
      className="notebook-ruled relative flex min-h-dvh w-full flex-col overflow-x-hidden text-ink antialiased"
    >
      <ApiWarmup />
      <BendingGridCanvas />

      {/* Vertical pale coral notebook margin line from Stitch Landing design */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-y-0 left-12 z-0 w-[1.5px] bg-[#E8A89A]/80 md:left-[72px]"
      />

      {/* Top Navigation Bar */}
      <header className="relative z-30 mx-auto flex w-full max-w-[1280px] items-center justify-between gap-3 px-6 pb-4 pt-6 md:px-[104px]">
        <Link href="#top" aria-label={t("brand.name")} className="inline-flex items-center rounded-lg">
          <BrandLogo size="md" />
        </Link>

        <nav aria-label="Primary navigation" className="flex flex-wrap items-center justify-end gap-3">
          <UiSoundToggle />
          <LocaleSwitcher />

          <Link
            href="/notebooks"
            className="hidden rounded-lg px-1.5 py-1 text-sm font-medium text-ink underline decoration-[#C5D5F5] decoration-2 underline-offset-4 transition-colors duration-150 hover:text-[#E0563B] sm:inline-block"
          >
            {t("nav.openNotebooks")}
          </Link>

          {signedInAccount ? (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-card px-3 py-1 text-xs font-semibold text-ink">
              <UserIcon aria-hidden="true" className="size-3.5 text-emerald" />
              <span className="max-w-[110px] truncate">{user.email?.split("@")[0] ?? t("auth.account")}</span>
              <button
                type="button"
                onClick={() => void signOut()}
                aria-label={t("auth.signOut")}
                title={t("auth.signOut")}
                className="ml-0.5 rounded-full p-1 text-ink-muted hover:bg-paper hover:text-coral"
              >
                <LogOut aria-hidden="true" className="size-3" />
              </button>
            </div>
          ) : (
            <Link
              href="/auth/signin"
              className="inline-flex min-h-9 items-center justify-center rounded-full border border-ink/25 bg-card px-4 py-1.5 text-sm font-semibold text-ink transition-colors hover:bg-paper"
            >
              {t("landing.signin")}
            </Link>
          )}
        </nav>
      </header>

      {/* Main Stitch Hero Composition */}
      <main className="relative z-20 mx-auto flex w-full max-w-[1280px] flex-1 flex-col items-center justify-center px-6 pb-12 pt-4 md:px-[104px]">
        <section aria-label="Hero" className="relative flex w-full max-w-[1040px] flex-col items-center py-6">
          {/* Concentric Translucent Water-Drop Ripple Rings */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 -top-12 z-0 flex items-center justify-center overflow-visible"
          >
            <div className="ripple-ring h-[340px] w-[340px] rounded-full border border-[#C5D5F5]/40" />
            <div
              className="ripple-ring absolute h-[500px] w-[500px] rounded-full border border-[#C5D5F5]/30"
              style={{ animationDelay: "1.4s" }}
            />
            <div
              className="ripple-ring absolute h-[660px] w-[660px] rounded-full border border-[#C5D5F5]/20"
              style={{ animationDelay: "2.8s" }}
            />
          </div>

          {/* 4 Stitch Hero Callouts + 4 Outer Rough.js Doodles (levitating & draggable) */}
          <FloatingDoodles viewportRef={viewportRef} />

          {/* Giant Centered Display Headline (Open Hero — responsive non-italic sizing for Bangla) */}
          <h1
            className={
              locale === "bn"
                ? "relative z-10 mx-auto mt-2 max-w-[16ch] select-none text-center font-sans text-[clamp(2.25rem,5.2vw,4.1rem)] font-bold leading-[1.24] tracking-normal text-ink"
                : "relative z-10 mt-2 select-none text-center font-display text-[44px] font-bold leading-[1.06] tracking-[-1px] text-ink md:text-[96px] md:leading-[98px] md:tracking-[-2px]"
            }
          >
            <span className="block">{t("landing.title.line1")}</span>
            <span className={locale === "bn" ? "mt-1 block not-italic" : "mt-1 block italic"}>
              {t("landing.title.lead")}{" "}
              <span className="relative inline-block">
                <span
                  aria-hidden="true"
                  className={
                    locale === "bn"
                      ? "absolute -inset-x-1.5 bottom-1 -z-10 h-4 -rotate-[0.6deg] rounded-sm bg-[#FCE172] md:bottom-1.5 md:h-6"
                      : "absolute -inset-x-2 bottom-2 -z-10 h-4 -rotate-[0.6deg] rounded-sm bg-[#FCE172] md:h-8"
                  }
                />
                {t("landing.title.mark")}
              </span>
            </span>
          </h1>

          {/* Centered Subheadline */}
          <p className="relative z-10 mt-8 max-w-[540px] text-center text-base leading-7 text-[#4A5268] sm:text-lg">
            {t("landing.subtitle")}
          </p>

          {/* Primary Terracotta Pill CTA Button */}
          <div className="relative z-10 mt-6">
            <Link
              href="/new"
              onClick={(e) => trigger({ x: e.clientX, y: e.clientY, reason: "lesson_start" })}
              className="inline-flex min-w-[220px] items-center justify-center rounded-full border-b-[3px] border-[#B93F27] bg-[#E0563B] px-12 py-4 text-[19px] font-bold leading-6 text-white shadow-sm transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0.5"
            >
              {t("landing.cta")}
            </Link>
          </div>

          {/* Bottom Tilted Dot-Grid Notebook Preview Card (below the CTA button) */}
          <motion.article
            style={
              interactiveMotion
                ? {
                    perspective: 900,
                    rotateX: smoothTiltX,
                    rotateY: smoothTiltY,
                  }
                : undefined
            }
            className="dot-grid relative z-10 mt-8 w-full max-w-[380px] -rotate-1 rounded-2xl border-[1.5px] border-ink px-6 py-4 shadow-lg will-change-transform"
          >
            <header className="mb-2">
              <p className="font-hand text-[28px] font-bold leading-8 text-[#1E3A7A]">1/2 + 1/4 = ?</p>
            </header>

            <div className="flex items-center justify-center gap-2 py-1">
              <svg width="60" height="60" viewBox="0 0 60 60" aria-label="One half fraction circle">
                <circle cx="30" cy="30" r="24" fill="#FBF8F1" stroke="#E0563B" strokeWidth="1.8" />
                <path d="M30,6 A24,24 0 0,1 30,54 Z" fill="#FFDDD6" stroke="#E0563B" strokeWidth="1.5" />
              </svg>
              <span className="font-hand text-[28px] font-bold leading-8 text-[#C93D22]">+</span>
              <svg width="60" height="60" viewBox="0 0 60 60" aria-label="One quarter fraction circle">
                <circle cx="30" cy="30" r="24" fill="#FBF8F1" stroke="#E0563B" strokeWidth="1.8" />
                <path
                  d="M30,30 L30,6 A24,24 0 0,1 54,30 Z"
                  fill="#FFDDD6"
                  stroke="#E0563B"
                  strokeWidth="1.5"
                />
                <line x1="30" y1="6" x2="30" y2="54" stroke="#E0563B" strokeWidth="1.4" />
                <line x1="6" y1="30" x2="54" y2="30" stroke="#E0563B" strokeWidth="1.4" />
              </svg>
              <span className="font-hand text-[28px] font-bold leading-8 text-[#C93D22]">= ?</span>
            </div>

            <footer className="mt-2 flex items-center justify-center gap-2 border-t border-ink/15 pt-2">
              <svg
                width="16"
                height="12"
                viewBox="0 0 16 12"
                fill="none"
                aria-hidden="true"
                className="shrink-0 text-[#E0563B]"
              >
                <rect x="0" y="6" width="2" height="6" rx="1" fill="currentColor" />
                <rect x="4" y="1" width="2" height="11" rx="1" fill="currentColor" />
                <rect x="8" y="4" width="2" height="8" rx="1" fill="currentColor" />
                <rect x="12" y="2" width="2" height="10" rx="1" fill="currentColor" />
              </svg>
              <span className="text-xs font-semibold text-[#4A5268]">{t("landing.preview.badge")}</span>
            </footer>
          </motion.article>
        </section>
      </main>
    </div>
  );
}

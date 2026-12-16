// ---- Path: apps/web/src/lib/tts/controller.ts ----
import type { SpeechDriver, SpeechItem, TierCaps, TierName, TierPref } from "./types";
import { clamp, planTiers, watchdogMs } from "./plan";
import type { Language } from "@tutor/shared";

export type ControllerEvents = { onProgress(p: number): void; onEnded(): void };
export type ControllerDeps = {
  drivers: Record<TierName, SpeechDriver>;
  caps(lang: Language): TierCaps;
  pref(): TierPref;
};

const DOWN_MS = 60_000;

/**
 * I-1: exactly one active driver. speak() always cancels the previous item first.
 * R-05: whatever happens, onEnded fires exactly once for a non-cancelled item — playback cannot deadlock.
 */
export class SpeechController {
  private run = 0;
  private cleanup: (() => void) | null = null;
  private activePause: (() => void) | null = null;
  private activeResume: (() => void) | null = null;
  private muted = false;
  private readonly down = new Map<TierName, number>();

  constructor(private readonly deps: ControllerDeps) {}

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  pause(): void {
    this.activePause?.();
  }

  resume(): void {
    this.activeResume?.();
  }

  speak(item: SpeechItem, rate: number, ev: ControllerEvents): void {
    this.cancel();
    const run = ++this.run;
    const caps = this.deps.caps(item.lang);
    const basePlan: TierName[] = this.muted
      ? ["caption"]
      : planTiers(this.deps.pref(), item.lang, caps).filter(
          (t) => t === "caption" || (this.down.get(t) ?? 0) <= Date.now(),
        );
    // When Studio fails transiently on an English lesson and Kokoro HD is already loaded, prefer Kokoro before OS Browser voice.
    const plan: TierName[] =
      !this.muted && basePlan[0] === "server" && caps.kokoro
        ? ["server", "kokoro", ...basePlan.filter((t) => t !== "server" && t !== "kokoro")]
        : basePlan;
    this.attempt(plan, 0, item, rate, ev, run, { p: 0 });
  }

  cancel(): void {
    this.run += 1;
    this.activePause = null;
    this.activeResume = null;
    this.cleanup?.();
    this.cleanup = null;
  }

  private attempt(
    plan: readonly TierName[],
    idx: number,
    item: SpeechItem,
    rate: number,
    ev: ControllerEvents,
    run: number,
    mono: { p: number },
  ): void {
    const tier: TierName = plan[idx] ?? "caption";
    const driver = this.deps.drivers[tier];
    let settled = false;
    let started = false;
    let paused = false;
    let watchdogRemaining = watchdogMs(item.text, item.lang, rate);
    let watchdogStartedAt = performance.now();
    let startTimer: ReturnType<typeof setTimeout> | null = null;
    let watchTimer: ReturnType<typeof setTimeout> | null = null;

    const stale = (): boolean => settled || run !== this.run;
    const clearTimers = (): void => {
      if (startTimer) clearTimeout(startTimer);
      if (watchTimer) clearTimeout(watchTimer);
      startTimer = null;
      watchTimer = null;
    };
    const settle = (): void => {
      settled = true;
      this.activePause = null;
      this.activeResume = null;
      clearTimers();
    };

    const finish = (): void => {
      if (stale()) return;
      settle();
      driver.cancel();
      this.cleanup = null;
      mono.p = 1;
      ev.onProgress(1);
      ev.onEnded();
    };

    const fail = (): void => {
      if (stale()) return;
      settle();
      driver.cancel();
      if (tier === "caption") return finish2();
      // Studio ("server") degrades per single step on transient 429/503 without disabling Studio for 60s.
      if (tier !== "server") this.down.set(tier, Date.now() + DOWN_MS);
      this.attempt(plan, idx + 1, item, rate, ev, run, mono);
    };
    // The caption timer cannot fail; if it somehow does, end the step rather than deadlock.
    const finish2 = (): void => {
      if (run !== this.run) return;
      this.activePause = null;
      this.activeResume = null;
      this.cleanup = null;
      ev.onProgress(1);
      ev.onEnded();
    };

    const scheduleWatchdog = (ms: number) => {
      if (watchTimer) clearTimeout(watchTimer);
      watchdogRemaining = Math.max(500, ms);
      watchdogStartedAt = performance.now();
      watchTimer = setTimeout(finish, watchdogRemaining);
    };

    this.activePause = () => {
      if (stale() || paused) return;
      paused = true;
      const elapsed = performance.now() - watchdogStartedAt;
      watchdogRemaining = Math.max(500, watchdogRemaining - elapsed);
      clearTimers();
      driver.pause?.();
    };

    this.activeResume = () => {
      if (stale() || !paused) return;
      paused = false;
      if (!started) {
        startTimer = setTimeout(() => {
          if (!started && !paused) fail();
        }, driver.startTimeoutMs);
      }
      scheduleWatchdog(watchdogRemaining);
      driver.resume?.();
    };

    this.cleanup = () => {
      settled = true;
      this.activePause = null;
      this.activeResume = null;
      clearTimers();
      driver.cancel();
    };

    startTimer = setTimeout(() => {
      if (!started && !paused) fail();
    }, driver.startTimeoutMs);
    scheduleWatchdog(watchdogRemaining);

    driver.speak(item, rate, {
      start: () => {
        started = true;
      },
      progress: (p) => {
        if (stale()) return;
        mono.p = Math.max(mono.p, clamp(p, 0, 1));
        ev.onProgress(mono.p);
      },
      end: finish,
      error: fail,
    });
  }
}

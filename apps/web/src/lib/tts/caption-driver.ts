// ---- Path: apps/web/src/lib/tts/caption-driver.ts ----
// Last-resort (and muted) tier: a pure timer that supports instant pause/resume cleanly.
import { captionDurationMs } from "./plan";
import type { DriverEvents, SpeechDriver, SpeechItem } from "./types";

export class CaptionDriver implements SpeechDriver {
  readonly tier = "caption" as const;
  readonly startTimeoutMs = 1000;
  private timer: ReturnType<typeof setInterval> | null = null;
  private elapsedMs = 0;
  private startedAt = 0;
  private dur = 0;
  private ev: DriverEvents | null = null;
  private paused = false;

  canSpeak(): boolean {
    return true;
  }

  speak(item: SpeechItem, rate: number, ev: DriverEvents): void {
    this.cancel();
    this.dur = captionDurationMs(item.text, item.lang, rate);
    this.elapsedMs = 0;
    this.paused = false;
    this.ev = ev;
    ev.start();
    this.startLoop();
  }

  private startLoop(): void {
    if (this.timer) clearInterval(this.timer);
    this.startedAt = performance.now();
    this.timer = setInterval(() => {
      if (this.paused || !this.ev) return;
      const total = this.elapsedMs + (performance.now() - this.startedAt);
      const p = total / Math.max(1, this.dur);
      if (p >= 1) {
        const cb = this.ev;
        this.cancel();
        cb.progress(1);
        cb.end();
      } else {
        this.ev.progress(p);
      }
    }, 100);
  }

  pause(): void {
    if (!this.timer || this.paused) return;
    this.elapsedMs += performance.now() - this.startedAt;
    clearInterval(this.timer);
    this.timer = null;
    this.paused = true;
  }

  resume(): void {
    if (!this.paused || !this.ev) return;
    this.paused = false;
    this.startLoop();
  }

  cancel(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.elapsedMs = 0;
    this.paused = false;
    this.ev = null;
  }
}

// ---- Path: apps/web/test/speech-controller.test.ts ----
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpeechController } from "../src/lib/tts/controller";
import type { DriverEvents, SpeechDriver, SpeechItem, TierName } from "../src/lib/tts/types";

type Mode = "ok" | "error" | "hang" | "silent";
type Fake = SpeechDriver & { calls: number; cancels: number; last: DriverEvents | null };

function fake(tier: TierName, mode: Mode): Fake {
  const d: Fake = {
    tier,
    startTimeoutMs: 1000,
    calls: 0,
    cancels: 0,
    last: null,
    canSpeak: () => true,
    speak: (_i: SpeechItem, _r: number, ev: DriverEvents) => {
      d.calls += 1;
      d.last = ev;
      if (mode === "ok") {
        ev.start();
        ev.progress(0.5);
        ev.end();
      } else if (mode === "error") ev.error();
      else if (mode === "hang") ev.start();
      // "silent": never calls anything → start timeout
    },
    cancel: () => {
      d.cancels += 1;
    },
  };
  return d;
}

const item: SpeechItem = { lessonId: "l", lang: "en", text: "Hello there", ref: { kind: "bridge", key: "resume" } };

function setup(modes: Partial<Record<TierName, Mode>>) {
  const drivers = {
    browser: fake("browser", modes.browser ?? "ok"),
    kokoro: fake("kokoro", modes.kokoro ?? "ok"),
    server: fake("server", modes.server ?? "ok"),
    caption: fake("caption", modes.caption ?? "ok"),
  };
  const ctl = new SpeechController({ drivers, caps: () => ({ browser: true, kokoro: false, server: true }), pref: () => "browser" });
  const progress: number[] = [];
  const ended = vi.fn();
  const ev = { onProgress: (p: number) => progress.push(p), onEnded: ended };
  return { drivers, ctl, progress, ended, ev };
}

describe("SpeechController", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("falls through to the next tier on error and ends exactly once", () => {
    const { drivers, ctl, ended, ev, progress } = setup({ browser: "error", server: "ok" });
    ctl.speak(item, 1, ev);
    expect(drivers.browser.calls).toBe(1);
    expect(drivers.server.calls).toBe(1);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(progress.at(-1)).toBe(1);
    expect([...progress].sort((a, b) => a - b)).toEqual(progress); // monotonic
  });

  it("skips a driver that never starts (start timeout)", () => {
    const { drivers, ctl, ended, ev } = setup({ browser: "silent", server: "ok" });
    ctl.speak(item, 1, ev);
    expect(ended).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1001);
    expect(drivers.server.calls).toBe(1);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("watchdog forces `ended` when a driver hangs mid-speech (never deadlocks)", () => {
    const { ctl, ended, ev } = setup({ browser: "hang" });
    ctl.speak(item, 1, ev);
    expect(ended).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("a cancelled item can never end late (epoch-style fencing)", () => {
    const { drivers, ctl, ended, ev } = setup({ browser: "hang" });
    ctl.speak(item, 1, ev);
    const late = drivers.browser.last;
    ctl.cancel();
    late?.end();
    vi.advanceTimersByTime(10_000);
    expect(ended).not.toHaveBeenCalled();
  });

  it("marks a failed tier down for 60 s", () => {
    const { drivers, ctl, ev } = setup({ browser: "error", server: "ok" });
    ctl.speak(item, 1, ev);
    ctl.speak(item, 1, ev);
    expect(drivers.browser.calls).toBe(1);
    vi.advanceTimersByTime(60_001);
    ctl.speak(item, 1, ev);
    expect(drivers.browser.calls).toBe(2);
  });

  it("falls back for a single step on transient server error without poisoning Studio tier", () => {
    const drivers = {
      browser: fake("browser", "ok"),
      kokoro: fake("kokoro", "ok"),
      server: fake("server", "error"),
      caption: fake("caption", "ok"),
    };
    const ctl = new SpeechController({
      drivers,
      caps: () => ({ browser: true, kokoro: false, server: true }),
      pref: () => "server",
    });
    const ev = { onProgress: () => undefined, onEnded: vi.fn() };
    ctl.speak(item, 1, ev);
    ctl.speak(item, 1, ev);
    expect(drivers.server.calls).toBe(2);
    expect(drivers.browser.calls).toBe(2);
  });

  it("falls all the way to the caption timer", () => {
    const { drivers, ctl, ended, ev } = setup({ browser: "error", server: "error", caption: "ok" });
    ctl.speak(item, 1, ev);
    expect(drivers.caption.calls).toBe(1);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("pauses and resumes cleanly without triggering premature watchdog completion, and honors mute", () => {
    const drivers = {
      browser: fake("browser", "hang"),
      kokoro: fake("kokoro", "ok"),
      server: fake("server", "ok"),
      caption: fake("caption", "ok"),
    };
    const pausedCalls = vi.fn();
    const resumedCalls = vi.fn();
    drivers.browser.pause = pausedCalls;
    drivers.browser.resume = resumedCalls;

    const ctl = new SpeechController({
      drivers,
      caps: () => ({ browser: true, kokoro: false, server: false }),
      pref: () => "browser",
    });
    const ended = vi.fn();
    ctl.speak(item, 1, { onProgress: () => undefined, onEnded: ended });

    ctl.pause();
    expect(pausedCalls).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(ended).not.toHaveBeenCalled(); // watchdog paused while paused

    ctl.resume();
    expect(resumedCalls).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(ended).toHaveBeenCalledTimes(1);

    // Muted routes directly to caption driver
    const ended2 = vi.fn();
    ctl.setMuted(true);
    ctl.speak(item, 1, { onProgress: () => undefined, onEnded: ended2 });
    expect(drivers.caption.calls).toBe(1);
    expect(ended2).toHaveBeenCalledTimes(1);
  });
});

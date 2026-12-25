// ---- Path: apps/web/src/lib/audio/ui-sounds.ts ----
// Lightweight, zero-dependency, 100% CSP-safe procedural UI micro-sounds via Web Audio API.
// No external audio files, no localStorage access (reads prefs via prefs.ts), auto-mutes during tutor voice.
import { loadPrefs } from "../prefs";

export type UiSoundKind = "click" | "pop" | "chime";

let audioCtx: AudioContext | null = null;
let unlocked = false;
let voiceActive = false;
let enabledCache: boolean | null = null;
let listenersBound = false;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function ensureContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function bindGestureUnlock(): void {
  if (listenersBound || typeof window === "undefined") return;
  listenersBound = true;
  const onGesture = () => {
    unlocked = true;
    const ctx = ensureContext();
    if (ctx && ctx.state === "running") {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    }
  };
  window.addEventListener("pointerdown", onGesture, { passive: true });
  window.addEventListener("keydown", onGesture, { passive: true });
}

export function isUiSoundsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  if (enabledCache === null) {
    enabledCache = loadPrefs().uiSoundsEnabled;
  }
  return enabledCache;
}

export function setUiSoundsEnabled(enabled: boolean): void {
  enabledCache = enabled;
}

/** Auto-mute UI micro-sounds whenever tutor TTS or Live Voice is speaking. */
export function setUiSoundsVoiceActive(active: boolean): void {
  voiceActive = active;
}

function shouldPlay(): boolean {
  if (typeof window === "undefined") return false;
  if (voiceActive) return false;
  if (!isUiSoundsEnabled()) return false;
  if (prefersReducedMotion()) return false;
  return true;
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startFreq: number;
    endFreq: number;
    startTime: number;
    duration: number;
    peakGain: number;
  },
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.startFreq, opts.startTime);
  if (opts.endFreq !== opts.startFreq) {
    osc.frequency.exponentialRampToValueAtTime(opts.endFreq, opts.startTime + opts.duration);
  }

  gain.gain.setValueAtTime(0.0001, opts.startTime);
  gain.gain.linearRampToValueAtTime(opts.peakGain, opts.startTime + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(opts.startTime);
  osc.stop(opts.startTime + opts.duration + 0.01);
}

/**
 * Play a subtle tactile micro-sound:
 * - `click`: soft warm pulse for primary buttons / mode pills
 * - `pop`: buoyant micro-pop for file upload / card selection
 * - `chime`: gentle two-note harmonic fifth for lesson ready / correct quiz answer
 */
export function playUiSound(kind: UiSoundKind, opts: { fromUserGesture?: boolean } = {}): void {
  bindGestureUnlock();
  if (opts.fromUserGesture) unlocked = true;
  if (!unlocked || !shouldPlay()) return;

  const ctx = ensureContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  try {
    if (kind === "click") {
      scheduleTone(ctx, {
        type: "triangle",
        startFreq: 520,
        endFreq: 380,
        startTime: now,
        duration: 0.036,
        peakGain: 0.03,
      });
    } else if (kind === "pop") {
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 320,
        endFreq: 560,
        startTime: now,
        duration: 0.065,
        peakGain: 0.038,
      });
    } else {
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 587.33, // D5
        endFreq: 587.33,
        startTime: now,
        duration: 0.14,
        peakGain: 0.032,
      });
      scheduleTone(ctx, {
        type: "sine",
        startFreq: 880, // A5
        endFreq: 880,
        startTime: now + 0.08,
        duration: 0.22,
        peakGain: 0.036,
      });
    }
  } catch {
    /* ignore Web Audio scheduling errors in restricted browsers */
  }
}

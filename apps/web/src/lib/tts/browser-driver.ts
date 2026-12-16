// ---- Path: apps/web/src/lib/tts/browser-driver.ts ----
// Tier 1 (default): window.speechSynthesis. Progress from `boundary`; estimated timer if none fire.
import { LIMITS } from "@tutor/shared";
import type { Language } from "@tutor/shared";
import { clamp, estimateRawMs } from "./plan";
import type { DriverEvents, SpeechDriver, SpeechItem } from "./types";

const TAGS: Record<Language, string[]> = {
  en: ["en-us", "en-gb", "en"],
  bn: ["bn-bd", "bn-in", "bn"],
  banglish: ["bn-bd", "bn-in", "bn"],
};

export interface BrowserVoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  default?: boolean;
}

const isMissingValue = (s: string | undefined | null): boolean => {
  if (!s) return true;
  const trimmed = s.trim();
  return trimmed.length === 0 || trimmed.toLowerCase() === "undefined" || trimmed.toLowerCase() === "null";
};

function voiceQualityScore(name: string): number {
  const lower = name.toLowerCase();
  let score = 0;
  if (/\b(natural|neural|online)\b/i.test(lower)) score += 100;
  if (/\bgoogle\b/i.test(lower)) score += 60;
  if (/\b(aria|ava|andrew|emma|jenny|samantha|daniel|karen|moira|nabanita|pradeep|tanishaa)\b/i.test(lower)) {
    score += 20;
  }
  if (/\b(david|mark|zira|george|hazel|susan|heera|ravi)\b/i.test(lower)) score -= 80;
  return score;
}

/**
 * Deduplicates by `voiceURI`, skips malformed `"undefined"` entries, and ranks human-like
 * Natural/Online/Google voices to the top while pushing legacy desktop voices to the bottom.
 */
export function rankBrowserVoices<T extends BrowserVoiceLike>(voices: readonly T[], lang: Language): T[] {
  const tags = TAGS[lang];
  const seen = new Set<string>();
  const scored: Array<{ voice: T; score: number }> = [];

  for (const v of voices) {
    if (isMissingValue(v.voiceURI) || isMissingValue(v.name) || isMissingValue(v.lang)) continue;
    if (seen.has(v.voiceURI)) continue;

    const normalizedLang = v.lang.toLowerCase().replace("_", "-");
    const tagRank = tags.findIndex((t) => normalizedLang === t || normalizedLang.startsWith(`${t}-`));
    if (tagRank === -1) continue;

    seen.add(v.voiceURI);
    const langBoost = (tags.length - tagRank) * 10;
    const score = voiceQualityScore(v.name) + langBoost;
    scored.push({ voice: v, score });
  }

  scored.sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));
  return scored.map((item) => item.voice);
}

export const browserSpeechSupported = (): boolean => typeof window !== "undefined" && "speechSynthesis" in window;

export function listVoices(lang: Language): SpeechSynthesisVoice[] {
  if (!browserSpeechSupported()) return [];
  return rankBrowserVoices(window.speechSynthesis.getVoices(), lang);
}

/** True when at least one human-like Natural / Neural / Online / Google browser voice is present for `lang`. */
export function hasNaturalBrowserVoice(lang: Language): boolean {
  return listVoices(lang).some((v) => /\b(natural|neural|online|google)\b/i.test(v.name));
}

export function pickVoice(lang: Language, preferredUri: string): SpeechSynthesisVoice | null {
  const all = listVoices(lang);
  if (all.length === 0) return null;
  if (preferredUri) {
    const match = all.find((v) => v.voiceURI === preferredUri);
    if (match) return match;
  }
  // Pick the highest-ranked natural/online voice first rather than legacy v.default (e.g. Microsoft David).
  return all[0] ?? null;
}

/** Call inside a user gesture so later speak() calls are allowed. */
export function unlockBrowserSpeech(): void {
  if (!browserSpeechSupported()) return;
  const u = new SpeechSynthesisUtterance("");
  u.volume = 0;
  window.speechSynthesis.speak(u);
}

export class BrowserDriver implements SpeechDriver {
  readonly tier = "browser" as const;
  readonly startTimeoutMs = 4000;
  private utter: SpeechSynthesisUtterance | null = null;
  private poll: ReturnType<typeof setInterval> | null = null;
  private pollState: { ev: DriverEvents; estMs: number; startedAt: number; elapsedMs: number; sawBoundary: boolean } | null = null;

  constructor(private readonly preferredVoice: () => string) {}

  canSpeak(lang: Language): boolean {
    return pickVoice(lang, this.preferredVoice()) !== null;
  }

  speak(item: SpeechItem, rate: number, ev: DriverEvents): void {
    this.cancel();
    const u = new SpeechSynthesisUtterance(item.text);
    const voice = pickVoice(item.lang, this.preferredVoice());
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = item.lang === "en" ? "en-US" : "bn-BD";
    }
    u.rate = clamp(rate, LIMITS.TTS_RATE_MIN, LIMITS.TTS_RATE_MAX);

    const len = Math.max(1, item.text.length);
    const estMs = Math.max(500, estimateRawMs(item.text, item.lang, rate));
    this.pollState = { ev, estMs, startedAt: 0, elapsedMs: 0, sawBoundary: false };

    const startPollLoop = () => {
      this.stopPoll();
      const ps = this.pollState;
      if (!ps) return;
      ps.startedAt = performance.now();
      this.poll = setInterval(() => {
        const cur = this.pollState;
        if (!cur || cur.sawBoundary) return;
        const total = cur.elapsedMs + (performance.now() - cur.startedAt);
        cur.ev.progress(Math.min(0.95, total / cur.estMs));
      }, 120);
    };

    u.onstart = () => {
      ev.start();
      startPollLoop();
    };
    u.onboundary = (e) => {
      if (this.pollState) this.pollState.sawBoundary = true;
      ev.progress(Math.min(1, e.charIndex / len));
    };
    u.onend = () => {
      this.stopPoll();
      this.pollState = null;
      ev.end();
    };
    u.onerror = (e) => {
      this.stopPoll();
      if (e.error === "canceled" || e.error === "interrupted") return;
      this.pollState = null;
      ev.error();
    };
    this.utter = u;
    window.speechSynthesis.speak(u);
  }

  pause(): void {
    const ps = this.pollState;
    if (ps && this.poll) {
      ps.elapsedMs += performance.now() - ps.startedAt;
    }
    this.stopPoll();
    if (browserSpeechSupported()) window.speechSynthesis.pause();
  }

  resume(): void {
    if (browserSpeechSupported()) window.speechSynthesis.resume();
    const ps = this.pollState;
    if (ps && !ps.sawBoundary && !this.poll) {
      ps.startedAt = performance.now();
      this.poll = setInterval(() => {
        const cur = this.pollState;
        if (!cur || cur.sawBoundary) return;
        const total = cur.elapsedMs + (performance.now() - cur.startedAt);
        cur.ev.progress(Math.min(0.95, total / cur.estMs));
      }, 120);
    }
  }

  cancel(): void {
    const u = this.utter;
    this.utter = null;
    this.pollState = null;
    this.stopPoll();
    if (u) {
      u.onstart = null;
      u.onboundary = null;
      u.onend = null;
      u.onerror = null;
    }
    if (browserSpeechSupported()) window.speechSynthesis.cancel();
  }

  private stopPoll(): void {
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
  }
}

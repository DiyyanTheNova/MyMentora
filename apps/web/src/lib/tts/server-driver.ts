// ---- Path: apps/web/src/lib/tts/server-driver.ts ----
// Tier 3: POST /v1/tts → WAV → the shared <audio>. Text is resolved server-side from `ref` (D19).
import { getVoicePresetMeta, type GeminiVoicePreset, type VoicePresetId } from "@tutor/shared";
import { fetchTts } from "../api-client";
import type { SharedAudioPlayer } from "./shared-audio";
import type { DriverEvents, SpeechDriver, SpeechItem } from "./types";

const MAX_SESSION_CLIPS = 64;

const keyOf = (i: SpeechItem, voicePreset?: GeminiVoicePreset): string =>
  `${i.lessonId}|${i.lang}|${voicePreset ?? ""}|${JSON.stringify(i.ref)}`;

export class ServerDriver implements SpeechDriver {
  readonly tier = "server" as const;
  readonly startTimeoutMs = 12_000;
  private ctl: AbortController | null = null;
  private readonly cache = new Map<string, Blob>();
  private readonly inflight = new Map<string, Promise<Blob>>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly player: SharedAudioPlayer,
    private readonly presetOf: () => VoicePresetId = () => "Kore",
    private readonly onStatus?: (failedReason: string | null) => void,
  ) {}

  canSpeak(): boolean {
    return true;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private load(item: SpeechItem, signal?: AbortSignal): Promise<Blob> {
    const voicePreset = getVoicePresetMeta(this.presetOf()).geminiVoiceName;
    const k = keyOf(item, voicePreset);
    const cachedBlob = this.cache.get(k);
    if (cachedBlob) {
      // Refresh LRU recency
      this.cache.delete(k);
      this.cache.set(k, cachedBlob);
      return Promise.resolve(cachedBlob);
    }

    const active = this.inflight.get(k);
    if (active) return active;

    // Serialize /v1/tts requests so prefetch and playback never burst parallel requests under free-tier RPM caps.
    const p = this.enqueue(async () => {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const again = this.cache.get(k);
      if (again) return again;
      const res = await fetchTts(
        {
          lesson_id: item.lessonId,
          language: item.lang,
          ...(voicePreset ? { voice_preset: voicePreset } : {}),
          ref: item.ref,
        },
        signal,
      );
      this.cache.set(k, res.blob);
      while (this.cache.size > MAX_SESSION_CLIPS) {
        const first = this.cache.keys().next();
        if (first.done) break;
        this.cache.delete(first.value);
      }
      return res.blob;
    }).finally(() => {
      this.inflight.delete(k);
    });

    this.inflight.set(k, p);
    return p;
  }

  /** Never counts as a quota hit twice: serialized behind active speech. Errors are swallowed. */
  prefetch(item: SpeechItem): void {
    void this.load(item).catch(() => undefined);
  }

  speak(item: SpeechItem, rate: number, ev: DriverEvents): void {
    this.cancel();
    const ctl = new AbortController();
    this.ctl = ctl;
    this.load(item, ctl.signal).then(
      (blob) => {
        if (ctl.signal.aborted) return;
        this.onStatus?.(null);
        this.player.play(blob, rate, ev);
      },
      (err: unknown) => {
        if (ctl.signal.aborted) return;
        const msg = err instanceof Error ? err.message : "tts_failed";
        console.warn("[mymentora:tts] Studio voice (/v1/tts) failed for step, using fallback:", msg);
        this.onStatus?.(msg);
        ev.error();
      },
    );
  }

  pause(): void {
    this.player.pause();
  }

  resume(): void {
    this.player.resume();
  }

  cancel(): void {
    this.ctl?.abort();
    this.ctl = null;
    this.player.stop();
  }
}

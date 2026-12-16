// ---- Path: apps/web/src/lib/tts/kokoro-driver.ts ----
import { getVoicePresetMeta, type Language, type VoicePresetId } from "@tutor/shared";
import type { KokoroIn, KokoroOut } from "./kokoro-protocol";
import type { SharedAudioPlayer } from "./shared-audio";
import type { DriverEvents, SpeechDriver, SpeechItem } from "./types";

export type KokoroStatus = "idle" | "loading" | "ready" | "unsupported" | "error";

export class KokoroDriver implements SpeechDriver {
  readonly tier = "kokoro" as const;
  readonly startTimeoutMs = 15_000;
  private worker: Worker | null = null;
  private status: KokoroStatus = "idle";
  private seq = 0;
  private readonly pending = new Map<number, (blob: Blob | null) => void>();

  constructor(
    private readonly player: SharedAudioPlayer,
    private readonly onStatus: (s: KokoroStatus) => void,
    private readonly presetOf: () => VoicePresetId = () => "kokoro_heart",
  ) {}

  static supported(): boolean {
    return typeof Worker !== "undefined" && typeof WebAssembly !== "undefined";
  }

  private set(s: KokoroStatus): void {
    this.status = s;
    this.onStatus(s);
  }

  canSpeak(lang: Language): boolean {
    return lang === "en" && this.status === "ready";
  }

  /** Lazy: only called after the student accepts KokoroOptInDialog. Unsupported → status "unsupported" (graceful). */
  warmup(): void {
    if (this.status === "loading" || this.status === "ready") return;
    if (!KokoroDriver.supported()) {
      this.set("unsupported");
      return;
    }
    this.set("loading");
    try {
      const w = new Worker(new URL("./kokoro.worker.ts", import.meta.url), { type: "module" });
      this.worker = w;
      w.onmessage = (m: MessageEvent<KokoroOut>) => {
        const msg = m.data;
        if (msg.type === "ready") this.set("ready");
        else if (msg.type === "audio") this.take(msg.id, msg.blob);
        else if (msg.id !== undefined) this.take(msg.id, null);
        else this.set("error");
      };
      w.onerror = () => this.set("error");
      const init: KokoroIn = { type: "init" };
      w.postMessage(init);
    } catch {
      this.set("error");
    }
  }

  private take(id: number, blob: Blob | null): void {
    const cb = this.pending.get(id);
    this.pending.delete(id);
    cb?.(blob);
  }

  speak(item: SpeechItem, rate: number, ev: DriverEvents): void {
    this.cancel();
    const w = this.worker;
    if (!w || this.status !== "ready") {
      ev.error();
      return;
    }
    const id = ++this.seq;
    // Synthesis `speed` carries the rate; playback stays at 1× so pitch is natural.
    this.pending.set(id, (blob) => {
      if (blob) this.player.play(blob, 1, ev);
      else ev.error();
    });
    const voice = getVoicePresetMeta(this.presetOf()).kokoroVoiceId ?? "af_heart";
    const msg: KokoroIn = { type: "synth", id, text: item.text, speed: rate, voice };
    w.postMessage(msg);
  }

  pause(): void {
    this.player.pause();
  }

  resume(): void {
    this.player.resume();
  }

  cancel(): void {
    this.pending.clear();
    this.player.stop();
  }

  dispose(): void {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
    this.status = "idle";
  }
}

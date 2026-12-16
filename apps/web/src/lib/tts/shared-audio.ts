// ---- Path: apps/web/src/lib/tts/shared-audio.ts ----
// The ONE <audio> element (I-1), shared by the Kokoro and Server tiers.
export type PlayCallbacks = { start(): void; progress(p: number): void; end(): void; error(): void };

function silentWav(): Blob {
  const samples = 240; // 10 ms @ 24 kHz
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 24000, true); v.setUint32(28, 48000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, samples * 2, true);
  return new Blob([buf], { type: "audio/wav" });
}

export class SharedAudioPlayer {
  private el: HTMLAudioElement | null = null;
  private url: string | null = null;
  private raf = 0;
  private gen = 0;
  private activeCb: PlayCallbacks | null = null;
  private isPaused = false;
  private onAutoplayBlocked: ((blocked: boolean) => void) | undefined;

  constructor(onAutoplayBlocked?: (blocked: boolean) => void) {
    this.onAutoplayBlocked = onAutoplayBlocked;
  }

  setAutoplayListener(cb?: (blocked: boolean) => void): void {
    this.onAutoplayBlocked = cb;
  }

  private ensure(): HTMLAudioElement {
    if (!this.el) {
      this.el = new Audio();
      this.el.preload = "auto";
    }
    return this.el;
  }

  /** Call from a user gesture (Start lesson). Plays 10 ms of silence so later play() calls are allowed. */
  unlock(): void {
    const el = this.ensure();
    const url = URL.createObjectURL(silentWav());
    el.src = url;
    void el
      .play()
      .then(() => {
        el.pause();
        this.onAutoplayBlocked?.(false);
      })
      .catch(() => undefined)
      .finally(() => URL.revokeObjectURL(url));
  }

  play(blob: Blob, rate: number, cb: PlayCallbacks): void {
    this.stop();
    const gen = ++this.gen;
    const el = this.ensure();
    this.activeCb = cb;
    this.isPaused = false;
    this.url = URL.createObjectURL(blob);
    el.src = this.url;
    el.preservesPitch = true;
    el.playbackRate = rate;
    el.onended = () => {
      if (gen !== this.gen) return;
      cb.progress(1);
      this.release();
      cb.end();
    };
    el.onerror = () => {
      if (gen !== this.gen) return;
      this.release();
      cb.error();
    };
    const tick = () => {
      if (gen !== this.gen || this.isPaused) return;
      const d = el.duration;
      if (Number.isFinite(d) && d > 0) cb.progress(Math.min(1, el.currentTime / d));
      this.raf = requestAnimationFrame(tick);
    };
    el.play().then(
      () => {
        if (gen !== this.gen) return;
        this.onAutoplayBlocked?.(false);
        cb.start();
        this.raf = requestAnimationFrame(tick);
      },
      (err: unknown) => {
        if (gen !== this.gen) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError") {
          console.warn("[mymentora:audio] Autoplay blocked by browser (NotAllowedError). Waiting for user tap.");
          this.onAutoplayBlocked?.(true);
        }
        this.release();
        cb.error(); // autoplay blocked / muted → controller falls to the next tier, finally the caption timer
      },
    );
  }

  pause(): void {
    if (!this.el || !this.url) return;
    this.isPaused = true;
    cancelAnimationFrame(this.raf);
    this.el.pause();
  }

  resume(): void {
    const el = this.el;
    const cb = this.activeCb;
    if (!el || !this.url || !cb || !this.isPaused) return;
    const gen = this.gen;
    this.isPaused = false;
    const tick = () => {
      if (gen !== this.gen || this.isPaused) return;
      const d = el.duration;
      if (Number.isFinite(d) && d > 0) cb.progress(Math.min(1, el.currentTime / d));
      this.raf = requestAnimationFrame(tick);
    };
    void el.play().then(
      () => {
        if (gen !== this.gen || this.isPaused) return;
        this.raf = requestAnimationFrame(tick);
      },
      () => undefined,
    );
  }

  stop(): void {
    this.gen += 1;
    this.isPaused = false;
    this.activeCb = null;
    cancelAnimationFrame(this.raf);
    if (this.el) {
      this.el.onended = null;
      this.el.onerror = null;
      this.el.pause();
    }
    this.release();
  }

  private release(): void {
    cancelAnimationFrame(this.raf);
    this.activeCb = null;
    this.isPaused = false;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }
}

// ---- Path: apps/web/src/lib/tts/kokoro.worker.ts ----
// Tier 2 (opt-in, lazy). Weights are fetched as DATA from Hugging Face after consent (§6.2).
// onnxruntime wasm is self-hosted in /public/ort by scripts/copy-ort.mjs — no third-party script ever loads.
import { env } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";
import type { KokoroIn, KokoroOut, KokoroVoiceId } from "./kokoro-protocol";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const DEFAULT_VOICE: KokoroVoiceId = "af_heart";

type WorkerScope = { postMessage(m: KokoroOut): void; onmessage: ((m: MessageEvent<KokoroIn>) => void) | null };
const scope = self as unknown as WorkerScope;

env.allowLocalModels = false;
const wasm = env.backends.onnx?.wasm;
if (wasm) wasm.wasmPaths = "/ort/";

let tts: KokoroTTS | null = null;

async function init(): Promise<void> {
  const hasGpu = "gpu" in navigator;
  const configs = hasGpu
    ? ([{ dtype: "fp32", device: "webgpu" }, { dtype: "q8", device: "wasm" }] as const)
    : ([{ dtype: "q8", device: "wasm" }] as const);
  for (const cfg of configs) {
    try {
      tts = await KokoroTTS.from_pretrained(MODEL, { dtype: cfg.dtype, device: cfg.device });
      scope.postMessage({ type: "ready" });
      return;
    } catch {
      tts = null;
    }
  }
  scope.postMessage({ type: "error" });
}

async function synth(id: number, text: string, speed: number, voice: KokoroVoiceId = DEFAULT_VOICE): Promise<void> {
  if (!tts) {
    scope.postMessage({ type: "error", id });
    return;
  }
  try {
    const audio = await tts.generate(text, { voice, speed });
    scope.postMessage({ type: "audio", id, blob: audio.toBlob() });
  } catch {
    scope.postMessage({ type: "error", id });
  }
}

scope.onmessage = (m) => {
  const msg = m.data;
  if (msg.type === "init") void init();
  else void synth(msg.id, msg.text, msg.speed, msg.voice);
};

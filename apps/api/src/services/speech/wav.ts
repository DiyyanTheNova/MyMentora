// ---- Path: /apps/api/src/services/speech/wav.ts ----
export const TTS_SAMPLE_RATE = 24_000;

/** PCM16 little-endian mono → WAV (44-byte RIFF header). */
export function pcm16ToWav(pcm: Buffer, sampleRate: number = TTS_SAMPLE_RATE, channels = 1): Buffer {
  const even = pcm.length - (pcm.length % 2);
  const data = pcm.subarray(0, even);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

/** Duration from byte length (the client trusts X-Audio-Duration-Ms for sync). */
export function pcmDurationMs(byteLength: number, sampleRate: number = TTS_SAMPLE_RATE, channels = 1): number {
  const frames = Math.floor(byteLength / (2 * channels));
  return Math.round((frames / sampleRate) * 1000);
}

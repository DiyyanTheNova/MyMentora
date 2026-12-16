// ---- Path: apps/web/scripts/copy-ort.mjs ----
// Self-hosts onnxruntime-web's wasm (D11/§6.2: no CDN scripts). Never fails the build; Kokoro just degrades.
import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "..", "public", "ort");
const say = (m) => process.stdout.write(`[copy-ort] ${m}\n`);

function findOrtDist(start) {
  let dir = dirname(start);
  for (;;) {
    for (const c of [join(dir, "node_modules", "onnxruntime-web"), join(dir, "onnxruntime-web")]) {
      if (existsSync(join(c, "dist"))) return join(c, "dist");
    }
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

try {
  const require = createRequire(import.meta.url);
  const dist = findOrtDist(require.resolve("@huggingface/transformers"));
  if (!dist) {
    say("onnxruntime-web not found; Kokoro tier will be unavailable.");
  } else {
    mkdirSync(out, { recursive: true });
    let n = 0;
    for (const f of readdirSync(dist)) {
      if (/^ort-wasm.*\.(wasm|mjs)$/.test(f)) {
        cpSync(join(dist, f), join(out, f));
        n += 1;
      }
    }
    say(`copied ${n} files to public/ort`);
  }
} catch (e) {
  say(`skipped (${e instanceof Error ? e.message : "unknown error"})`);
}

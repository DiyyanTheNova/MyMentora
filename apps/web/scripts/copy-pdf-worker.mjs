// ---- Path: apps/web/scripts/copy-pdf-worker.mjs ----
// Self-hosts pdfjs-dist's worker script in public/pdf.worker.min.mjs (strict script-src 'self' CSP; zero CDN scripts).
import { createRequire } from "node:module";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "..", "public");
const outFile = join(outDir, "pdf.worker.min.mjs");
const say = (m) => process.stdout.write(`[copy-pdf-worker] ${m}\n`);

function findWorker(start) {
  let dir = dirname(start);
  for (;;) {
    for (const candidate of [
      join(dir, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs"),
      join(dir, "build", "pdf.worker.min.mjs"),
    ]) {
      if (existsSync(candidate)) return candidate;
    }
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

try {
  const require = createRequire(import.meta.url);
  const src = findWorker(require.resolve("pdfjs-dist/package.json"));
  if (!src) {
    say("pdf.worker.min.mjs not found; client PDF extraction will fall back to server upload.");
  } else {
    mkdirSync(outDir, { recursive: true });
    cpSync(src, outFile);
    say("copied pdf.worker.min.mjs to public/pdf.worker.min.mjs");
  }
} catch (e) {
  say(`skipped (${e instanceof Error ? e.message : "unknown error"})`);
}

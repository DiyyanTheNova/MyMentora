// ---- Path: /apps/api/tsup.config.ts ----
import { defineConfig } from "tsup";

export default defineConfig({
  // `pdf-worker` is a separate entry so it lands at dist/pdf-worker.js, next to dist/server.js (see pdf-extract.ts → workerUrl()).
  entry: { server: "src/server.ts", "pdf-worker": "src/services/ingest/pdf-worker.ts" },
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  clean: true,
  splitting: false,
  noExternal: ["@tutor/shared"], // D3: shared ships TS source → bundle it
});

// ---- Path: /apps/api/vitest.config.ts ----
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    testTimeout: 15_000,
    server: { deps: { inline: [/@tutor\/shared/] } },
  },
});

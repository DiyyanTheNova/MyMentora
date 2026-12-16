// ---- Path: /apps/api/src/server.ts ----
import { EnvError, loadEnv, type Env } from "./config/env";
import { buildApp } from "./app";

let env: Env;
try {
  env = loadEnv();
} catch (e) {
  // Names only — never values (S-41).
  console.error(e instanceof EnvError ? e.message : "Invalid environment");
  process.exit(1);
}

const app = await buildApp({ env });

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "shutting down");
  try {
    await app.close();
    process.exit(0);
  } catch {
    process.exit(1);
  }
};
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ host: env.HOST, port: env.PORT }); // 0.0.0.0 for Render
} catch (err) {
  app.log.error({ err }, "failed to start");
  process.exit(1);
}

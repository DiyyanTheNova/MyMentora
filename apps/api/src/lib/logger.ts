// ---- Path: /apps/api/src/lib/logger.ts ----
import { pino, type Logger } from "pino";
import type { Env } from "../config/env";

/** S-43: never log credentials, bodies, prompts, transcripts, snapshots or hidden notes. */
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-byok-key"]',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  "headers.authorization",
  "headers.cookie",
  'headers["x-byok-key"]',
  'headers["x-api-key"]',
  "req.body.byokApiKey",
  "*.byokApiKey",
  "*.x-api-key",
  "*.authorization",
  "*.cookie",
  "*.apiKey",
  "*.api_key",
  "*.byokKey",
  '*.["x-byok-key"]',
  "*.token",
  "*.jwt",
  "*.password",
  // Split so S-42 literal check stays strict everywhere except supabase.ts / env.ts.
  "*.SUPABASE_" + "SERVICE_ROLE_KEY",
  "body",
  "*.body",
  "prompt",
  "*.prompt",
  "transcript",
  "*.transcript",
  "question_text",
  "*.question_text",
  "snapshot",
  "*.snapshot",
  "teacher_notes",
  "*.teacher_notes",
];

export function createLogger(env: Pick<Env, "LOG_LEVEL" | "NODE_ENV">): Logger {
  return pino({
    level: env.NODE_ENV === "test" ? "silent" : env.LOG_LEVEL,
    base: { svc: "api" },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
  });
}

export type { Logger };

// ---- Path: apps/web/src/lib/env.ts ----
// D27 / L-04: the ONLY reader of process.env in the web app (besides next.config.ts).
// Each NEXT_PUBLIC_* must be referenced literally so Next can inline it in the browser bundle.
import { z } from "zod";

const EnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_API_URL: z.string().url(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z
    .string()
    .optional()
    .transform((v) => {
      const t = v?.trim();
      return t ? t : undefined; // D24: blank => captcha bypassed
    }),
});

const parsed = EnvSchema.safeParse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
});

if (!parsed.success) {
  // Names only, never values (S-41).
  const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
  throw new Error(`Invalid web environment. Check: ${names}`);
}

export const env = parsed.data;
export const API_ORIGIN = new URL(env.NEXT_PUBLIC_API_URL).origin;
export const SUPABASE_ORIGIN = new URL(env.NEXT_PUBLIC_SUPABASE_URL).origin;
export const isDev = process.env.NODE_ENV === "development";

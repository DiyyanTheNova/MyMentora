// ---- Path: apps/web/src/lib/auth-token.ts ----
// Token stays in memory / Supabase cookies (S-35). Never stored in localStorage.
import { createBrowserClient } from "@supabase/ssr";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

let client: SupabaseClient | null = null;
let pendingAnonSignIn: Promise<Session | null> | null = null;

export function getSupabase(): SupabaseClient {
  client ??= createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}

/**
 * D5 / D24: Zero-friction guest auth via Supabase Anonymous Sign-Ins.
 * Turnstile captcha is bypassed when NEXT_PUBLIC_TURNSTILE_SITE_KEY is blank.
 */
export async function ensureAnonymousSession(): Promise<Session | null> {
  const supabase = getSupabase();
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session;

  if (!pendingAnonSignIn) {
    pendingAnonSignIn = supabase.auth
      .signInAnonymously()
      .then((res) => res.data.session ?? null)
      .catch(() => null)
      .finally(() => {
        pendingAnonSignIn = null;
      });
  }
  return pendingAnonSignIn;
}

export async function getAccessToken(): Promise<string | null> {
  const session = await ensureAnonymousSession();
  return session?.access_token ?? null;
}

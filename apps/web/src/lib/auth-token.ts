// ---- Path: apps/web/src/lib/auth-token.ts ----
// Token stays in memory / Supabase cookies (S-35). Never stored in localStorage.
import { createBrowserClient } from "@supabase/ssr";
import type { AuthError, Session, SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

export interface AuthSessionResult {
  session: Session | null;
  errorStatus: number | null;
  errorMessage: string | null;
}

let client: SupabaseClient | null = null;
let pendingAnonSignIn: Promise<AuthSessionResult> | null = null;
let pendingRefresh: Promise<AuthSessionResult> | null = null;

function extractAuthError(err: AuthError | Error | unknown): { status: number | null; message: string } {
  if (typeof err === "object" && err !== null) {
    const rec = err as { status?: unknown; message?: unknown };
    const status = typeof rec.status === "number" ? rec.status : null;
    const message = typeof rec.message === "string" && rec.message.trim().length > 0 ? rec.message : "Authentication failed.";
    return { status, message };
  }
  return { status: null, message: "Authentication failed." };
}

export function getSupabase(): SupabaseClient {
  client ??= createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}

/**
 * D5 / D24: Zero-friction guest auth via Supabase Anonymous Sign-Ins.
 * Surfaces structured status/message so callers can diagnose 401/422 failures instead of spamming /v1/*.
 */
export async function ensureAnonymousSessionDetailed(): Promise<AuthSessionResult> {
  const supabase = getSupabase();
  try {
    const { data, error } = await supabase.auth.getSession();
    if (data.session) {
      return { session: data.session, errorStatus: null, errorMessage: null };
    }
    if (error && !pendingAnonSignIn) {
      const parsed = extractAuthError(error);
      if (parsed.status === 401 || parsed.status === 422) {
        return { session: null, errorStatus: parsed.status, errorMessage: parsed.message };
      }
    }
  } catch (err) {
    const parsed = extractAuthError(err);
    return { session: null, errorStatus: parsed.status, errorMessage: parsed.message };
  }

  if (!pendingAnonSignIn) {
    pendingAnonSignIn = supabase.auth
      .signInAnonymously()
      .then((res): AuthSessionResult => {
        if (res.data.session) {
          return { session: res.data.session, errorStatus: null, errorMessage: null };
        }
        if (res.error) {
          const parsed = extractAuthError(res.error);
          return { session: null, errorStatus: parsed.status, errorMessage: parsed.message };
        }
        return { session: null, errorStatus: 401, errorMessage: "Anonymous sign-in returned no session." };
      })
      .catch((err): AuthSessionResult => {
        const parsed = extractAuthError(err);
        return { session: null, errorStatus: parsed.status, errorMessage: parsed.message };
      })
      .finally(() => {
        pendingAnonSignIn = null;
      });
  }
  return pendingAnonSignIn;
}

export async function ensureAnonymousSession(): Promise<Session | null> {
  const result = await ensureAnonymousSessionDetailed();
  return result.session;
}

/** Attempts one silent token refresh, falling back to a fresh anonymous session if needed. */
export async function refreshOrRenewSession(): Promise<AuthSessionResult> {
  if (!pendingRefresh) {
    pendingRefresh = (async (): Promise<AuthSessionResult> => {
      const supabase = getSupabase();
      try {
        const { data: current } = await supabase.auth.getSession();
        if (current.session?.refresh_token) {
          const refreshed = await supabase.auth.refreshSession();
          if (refreshed.data.session) {
            return { session: refreshed.data.session, errorStatus: null, errorMessage: null };
          }
        }
      } catch {
        /* fall through to fresh anonymous session */
      }

      try {
        const anon = await supabase.auth.signInAnonymously();
        if (anon.data.session) {
          return { session: anon.data.session, errorStatus: null, errorMessage: null };
        }
        if (anon.error) {
          const parsed = extractAuthError(anon.error);
          return { session: null, errorStatus: parsed.status, errorMessage: parsed.message };
        }
      } catch (err) {
        const parsed = extractAuthError(err);
        return { session: null, errorStatus: parsed.status, errorMessage: parsed.message };
      }
      return { session: null, errorStatus: 401, errorMessage: "Could not refresh session." };
    })().finally(() => {
      pendingRefresh = null;
    });
  }
  return pendingRefresh;
}

export async function getAccessToken(): Promise<string | null> {
  const session = await ensureAnonymousSession();
  return session?.access_token ?? null;
}

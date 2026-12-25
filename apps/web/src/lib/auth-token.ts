// ---- Path: apps/web/src/lib/auth-token.ts ----
// Token stays in memory / Supabase cookies (S-35). Never stored in localStorage.
import { createBrowserClient } from "@supabase/ssr";
import type { AuthError, Session, SupabaseClient } from "@supabase/supabase-js";
import { env } from "./env";

export interface AuthSessionResult {
  session: Session | null;
  errorStatus: number | null;
  errorCode: string | null;
  errorMessage: string | null;
}

let client: SupabaseClient | null = null;
let pendingAnonSignIn: Promise<AuthSessionResult> | null = null;
let pendingRefresh: Promise<AuthSessionResult> | null = null;

function extractAuthError(err: AuthError | Error | unknown): {
  status: number | null;
  code: string | null;
  message: string;
} {
  if (typeof err === "object" && err !== null) {
    const rec = err as { status?: unknown; code?: unknown; message?: unknown };
    const status = typeof rec.status === "number" ? rec.status : null;
    const code = typeof rec.code === "string" && rec.code.trim().length > 0 ? rec.code.trim() : null;
    const message =
      typeof rec.message === "string" && rec.message.trim().length > 0
        ? rec.message
        : "Authentication failed.";
    return { status, code, message };
  }
  return { status: null, code: null, message: "Authentication failed." };
}

function logGuestAuthFailure(context: string, parsed: { status: number | null; code: string | null; message: string }): void {
  // Logs status/code/message only — never API keys, tokens, or headers.
  console.warn(`[auth] ${context}`, {
    status: parsed.status,
    code: parsed.code,
    message: parsed.message,
  });
}

export function getSupabase(): SupabaseClient {
  client ??= createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return client;
}

/**
 * D5 / D24: Zero-friction guest auth via Supabase Anonymous Sign-Ins.
 * Surfaces structured status/code/message so callers can diagnose 401/422 failures instead of spamming /v1/*.
 */
export async function ensureAnonymousSessionDetailed(): Promise<AuthSessionResult> {
  const supabase = getSupabase();
  try {
    const { data, error } = await supabase.auth.getSession();
    if (data.session) {
      return { session: data.session, errorStatus: null, errorCode: null, errorMessage: null };
    }
    if (error && !pendingAnonSignIn) {
      const parsed = extractAuthError(error);
      if (parsed.status === 401 || parsed.status === 422) {
        logGuestAuthFailure("getSession failed", parsed);
        return {
          session: null,
          errorStatus: parsed.status,
          errorCode: parsed.code,
          errorMessage: parsed.message,
        };
      }
    }
  } catch (err) {
    const parsed = extractAuthError(err);
    logGuestAuthFailure("getSession threw", parsed);
    return {
      session: null,
      errorStatus: parsed.status,
      errorCode: parsed.code,
      errorMessage: parsed.message,
    };
  }

  if (!pendingAnonSignIn) {
    pendingAnonSignIn = supabase.auth
      .signInAnonymously()
      .then((res): AuthSessionResult => {
        if (res.data.session) {
          return { session: res.data.session, errorStatus: null, errorCode: null, errorMessage: null };
        }
        if (res.error) {
          const parsed = extractAuthError(res.error);
          logGuestAuthFailure("signInAnonymously failed", parsed);
          return {
            session: null,
            errorStatus: parsed.status,
            errorCode: parsed.code,
            errorMessage: parsed.message,
          };
        }
        const empty = { status: 401, code: "no_session", message: "Anonymous sign-in returned no session." };
        logGuestAuthFailure("signInAnonymously returned empty session", empty);
        return {
          session: null,
          errorStatus: empty.status,
          errorCode: empty.code,
          errorMessage: empty.message,
        };
      })
      .catch((err): AuthSessionResult => {
        const parsed = extractAuthError(err);
        logGuestAuthFailure("signInAnonymously threw", parsed);
        return {
          session: null,
          errorStatus: parsed.status,
          errorCode: parsed.code,
          errorMessage: parsed.message,
        };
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
            return { session: refreshed.data.session, errorStatus: null, errorCode: null, errorMessage: null };
          }
        }
      } catch {
        /* fall through to fresh anonymous session */
      }

      try {
        const anon = await supabase.auth.signInAnonymously();
        if (anon.data.session) {
          return { session: anon.data.session, errorStatus: null, errorCode: null, errorMessage: null };
        }
        if (anon.error) {
          const parsed = extractAuthError(anon.error);
          logGuestAuthFailure("refreshOrRenewSession signInAnonymously failed", parsed);
          return {
            session: null,
            errorStatus: parsed.status,
            errorCode: parsed.code,
            errorMessage: parsed.message,
          };
        }
      } catch (err) {
        const parsed = extractAuthError(err);
        logGuestAuthFailure("refreshOrRenewSession threw", parsed);
        return {
          session: null,
          errorStatus: parsed.status,
          errorCode: parsed.code,
          errorMessage: parsed.message,
        };
      }
      return { session: null, errorStatus: 401, errorCode: "refresh_failed", errorMessage: "Could not refresh session." };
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

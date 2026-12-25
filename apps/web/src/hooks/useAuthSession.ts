// ---- Path: apps/web/src/hooks/useAuthSession.ts ----
"use client";

import type { User } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { ensureAnonymousSessionDetailed, getSupabase, refreshOrRenewSession } from "../lib/auth-token";

export function useAuthSession(opts: { autoGuest?: boolean } = {}) {
  const autoGuest = opts.autoGuest ?? true;
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authErrorStatus, setAuthErrorStatus] = useState<number | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [authErrorMessage, setAuthErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const supabase = getSupabase();

    if (autoGuest) {
      void ensureAnonymousSessionDetailed().then((result) => {
        if (!active) return;
        setUser(result.session?.user ?? null);
        if (!result.session && result.errorMessage) {
          setAuthErrorStatus(result.errorStatus);
          setAuthErrorCode(result.errorCode);
          setAuthErrorMessage(result.errorMessage);
          setError(result.errorMessage);
        } else {
          setAuthErrorStatus(null);
          setAuthErrorCode(null);
          setAuthErrorMessage(null);
        }
        setLoading(false);
      });
    } else {
      void supabase.auth.getSession().then(({ data }) => {
        if (!active) return;
        setUser(data.session?.user ?? null);
        setLoading(false);
      });
    }

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      if (session?.user) {
        setAuthErrorStatus(null);
        setAuthErrorCode(null);
        setAuthErrorMessage(null);
        setError(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [autoGuest]);

  const retrySession = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setAuthErrorStatus(null);
    setAuthErrorCode(null);
    setAuthErrorMessage(null);
    const result = await refreshOrRenewSession();
    setUser(result.session?.user ?? null);
    if (!result.session) {
      setAuthErrorStatus(result.errorStatus ?? 401);
      setAuthErrorCode(result.errorCode);
      setAuthErrorMessage(result.errorMessage ?? "Authentication failed.");
      setError(result.errorMessage ?? "Authentication failed.");
      setLoading(false);
      return false;
    }
    setLoading(false);
    return true;
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<boolean> => {
    setError(null);
    setAuthErrorStatus(null);
    setAuthErrorMessage(null);
    const supabase = getSupabase();
    const { data, error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (err) {
      setError(err.message);
      setAuthErrorStatus(typeof err.status === "number" ? err.status : null);
      setAuthErrorMessage(err.message);
      return false;
    }
    setUser(data.user ?? null);
    return true;
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; needsConfirm: boolean }> => {
      setError(null);
      const supabase = getSupabase();
      // D6: if user is currently an anonymous guest, upgrade in-place so their existing lessons stay attached.
      if (user?.is_anonymous) {
        const { data, error: err } = await supabase.auth.updateUser({
          email: email.trim(),
          password,
        });
        if (err) {
          setError(err.message);
          return { ok: false, needsConfirm: false };
        }
        setUser(data.user ?? null);
        return { ok: true, needsConfirm: true };
      }

      const { data, error: err } = await supabase.auth.signUp({
        email: email.trim(),
        password,
      });
      if (err) {
        setError(err.message);
        return { ok: false, needsConfirm: false };
      }
      setUser(data.user ?? null);
      return { ok: true, needsConfirm: !data.session };
    },
    [user?.is_anonymous],
  );

  const sendMagicLink = useCallback(async (email: string): Promise<boolean> => {
    setError(null);
    const supabase = getSupabase();
    const { error: err } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: typeof window !== "undefined" ? `${window.location.origin}/new` : undefined,
      },
    });
    if (err) {
      setError(err.message);
      return false;
    }
    return true;
  }, []);

  const continueAsGuest = useCallback(async (): Promise<boolean> => {
    setError(null);
    setAuthErrorStatus(null);
    setAuthErrorCode(null);
    setAuthErrorMessage(null);
    const supabase = getSupabase();
    const { data, error: err } = await supabase.auth.signInAnonymously();
    if (err) {
      const status = typeof err.status === "number" ? err.status : null;
      const code = typeof (err as { code?: unknown }).code === "string" ? (err as { code: string }).code : null;
      console.warn("[auth] continueAsGuest failed", { status, code, message: err.message });
      setError(err.message);
      setAuthErrorStatus(status);
      setAuthErrorCode(code);
      setAuthErrorMessage(err.message);
      return false;
    }
    setUser(data.session?.user ?? null);
    return true;
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    setError(null);
    setAuthErrorStatus(null);
    setAuthErrorMessage(null);
    const supabase = getSupabase();
    await supabase.auth.signOut();
    setUser(null);
  }, []);

  /** D6: In-place guest -> permanent account upgrade (same uid, nothing to migrate). */
  const upgradeWithEmail = useCallback(async (email: string, password: string): Promise<boolean> => {
    setError(null);
    const supabase = getSupabase();
    const { data, error: err } = await supabase.auth.updateUser({ email: email.trim(), password });
    if (err) {
      setError(err.message);
      return false;
    }
    setUser(data.user ?? null);
    return true;
  }, []);

  const linkOAuth = useCallback(async (provider: "google" | "github"): Promise<boolean> => {
    setError(null);
    const supabase = getSupabase();
    const { error: err } = await supabase.auth.linkIdentity({ provider });
    if (err) {
      setError(err.message);
      return false;
    }
    return true;
  }, []);

  return {
    user,
    isAnonymous: user?.is_anonymous ?? true,
    sessionReady: !loading && user !== null,
    loading,
    error,
    authErrorStatus,
    authErrorCode,
    authErrorMessage,
    retrySession,
    clearError: () => {
      setError(null);
      setAuthErrorStatus(null);
      setAuthErrorCode(null);
      setAuthErrorMessage(null);
    },
    signInWithEmail,
    signUpWithEmail,
    sendMagicLink,
    continueAsGuest,
    signOut,
    upgradeWithEmail,
    linkOAuth,
  };
}

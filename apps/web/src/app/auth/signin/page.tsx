// ---- Path: apps/web/src/app/auth/signin/page.tsx ----
"use client";

import { ArrowLeft, Loader2, Mail } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LocaleSwitcher } from "@/components/ui/LocaleSwitcher";
import { useAuthSession } from "@/hooks/useAuthSession";
import { useLocale } from "@/lib/i18n/LocaleProvider";

export default function SignInPage() {
  const router = useRouter();
  const { t } = useLocale();
  const { user, isAnonymous, error, clearError, signInWithEmail, signUpWithEmail, sendMagicLink, continueAsGuest, signOut } =
    useAuthSession({ autoGuest: false });

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"submit" | "magic" | "guest" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setNotice(null);
    clearError();
    setBusy("submit");
    try {
      if (mode === "signin") {
        const ok = await signInWithEmail(email, password);
        if (ok) router.push("/new");
      } else {
        const res = await signUpWithEmail(email, password);
        if (res.ok) {
          if (res.needsConfirm) setNotice(t("auth.signin.checkEmail"));
          else router.push("/new");
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const onMagic = async () => {
    if (!email.trim()) return;
    setNotice(null);
    clearError();
    setBusy("magic");
    try {
      const ok = await sendMagicLink(email);
      if (ok) setNotice(t("auth.signin.magicSent"));
    } finally {
      setBusy(null);
    }
  };

  const onGuest = async () => {
    setNotice(null);
    clearError();
    setBusy("guest");
    try {
      const ok = await continueAsGuest();
      if (ok) router.push("/new");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="dot-grid flex min-h-dvh flex-col px-4 py-6 text-ink">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-ink hover:text-coral">
          <ArrowLeft aria-hidden="true" className="size-4" />
          <BrandLogo size="sm" />
        </Link>
        <LocaleSwitcher />
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-8">
        <div className="rounded-2xl border-[1.5px] border-ink bg-card p-6 shadow-md sm:p-8">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            {t("auth.signin.title")}
          </h1>
          <p className="mt-1.5 text-sm text-ink-muted">{t("auth.signin.subtitle")}</p>

          {user && !isAnonymous ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-xl border border-ink/15 bg-paper px-4 py-3 text-sm">
                <p className="font-semibold text-ink">{user.email ?? t("auth.account")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/notebooks"
                  className="inline-flex flex-1 items-center justify-center rounded-full border-b-[2px] border-[#B93F27] bg-coral px-5 py-2.5 text-sm font-bold text-white"
                >
                  {t("nav.notebooks")}
                </Link>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center justify-center rounded-full border border-ink/20 bg-paper px-4 py-2.5 text-sm font-semibold text-ink hover:bg-card"
                >
                  {t("auth.signOut")}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void onSubmit(e)} className="mt-6 space-y-4">
              <label className="block space-y-1 text-xs font-semibold text-ink">
                <span>{t("auth.signin.emailLabel")}</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    clearError();
                    setNotice(null);
                    setEmail(e.target.value);
                  }}
                  placeholder={t("keepModal.emailPlaceholder")}
                  className="w-full rounded-xl border border-ink/20 bg-paper px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted"
                />
              </label>

              <label className="block space-y-1 text-xs font-semibold text-ink">
                <span>{t("auth.signin.passwordLabel")}</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => {
                    clearError();
                    setNotice(null);
                    setPassword(e.target.value);
                  }}
                  placeholder={t("keepModal.passwordPlaceholder")}
                  className="w-full rounded-xl border border-ink/20 bg-paper px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted"
                />
              </label>

              {error && (
                <p role="alert" className="rounded-xl border border-coral/40 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-coral">
                  {error}
                </p>
              )}

              {notice && (
                <p role="status" className="rounded-xl border border-emerald/40 bg-paper px-3 py-2 text-xs font-semibold text-emerald">
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={busy !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border-b-[2px] border-[#B93F27] bg-coral px-5 py-2.5 text-sm font-bold text-white shadow-xs transition-opacity disabled:opacity-60"
              >
                {busy === "submit" && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                <span>{mode === "signin" ? t("auth.signin.signInBtn") : t("auth.signin.signUpBtn")}</span>
              </button>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy !== null || !email.trim()}
                  onClick={() => void onMagic()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-ink/20 bg-paper px-4 py-2 text-xs font-semibold text-ink hover:bg-card disabled:opacity-50"
                >
                  <Mail aria-hidden="true" className="size-3.5" />
                  <span>{t("auth.signin.magicBtn")}</span>
                </button>

                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void onGuest()}
                  className="inline-flex w-full items-center justify-center rounded-full border border-ink/15 bg-card px-4 py-2 text-xs font-semibold text-ink-muted hover:text-ink disabled:opacity-50"
                >
                  {busy === "guest" ? t("new.submitting") : t("auth.signin.guestBtn")}
                </button>
              </div>

              <div className="border-t border-ink/10 pt-3 text-center">
                <button
                  type="button"
                  onClick={() => {
                    clearError();
                    setNotice(null);
                    setMode((m) => (m === "signin" ? "signup" : "signin"));
                  }}
                  className="text-xs font-semibold text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  {mode === "signin" ? t("auth.signin.switchSignUp") : t("auth.signin.switchSignIn")}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

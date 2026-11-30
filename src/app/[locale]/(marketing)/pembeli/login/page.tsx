"use client";

import Link from "next/link";
import { Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import MarketingAuthShell from "@/components/marketing/auth/MarketingAuthShell";
import { authInputClass } from "@/components/marketing/auth/styles";
import { useState, useTransition, Suspense, useEffect } from "react";
import { createBrowserClient } from '@supabase/ssr';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { sanitizeMarketingReturnPath, buildMarketingAuthLink } from "@/lib/marketing-return-path";
import { resolveLmsPostLoginDestination } from "@/lib/lms-auth-redirect";
import {
  buildMarketingAuthTarget,
  buildMarketingOAuthCallbackUrl,
  isSignInReceiptValid,
  isSignOutReceiptValid,
  isCompletionSuccessReceipt,
  parseMarketingQueryParams,
} from "@/lib/marketing-auth-flow";
import { buildGoogleOAuthStartUrl } from "@/lib/google-oauth";
import { isEmailNotConfirmedError, verifySignupOtp, resendSignupOtp } from "@/lib/marketing-otp";
import EmailOtpStep from "@/components/marketing/auth/EmailOtpStep";
import { completeMarketingProfileAction, recordSignupLeadAction } from "../auth-actions";

function MarketingLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === 'en' ? 'en' : 'id') as 'id' | 'en';
  const t = useTranslations('Auth');
  const googleError = (code: string) => t(code === 'google_not_configured' ? 'err_google_not_configured' : 'err_google_failed');

  const querySelection = parseMarketingQueryParams(searchParams);
  const isIdleExpired = searchParams.get('reason') === 'idle';
  const initialUrlError =
    querySelection.error === 'auth_failed' || querySelection.error === 'google_not_configured'
      ? (googleError(querySelection.error) ?? "")
      : "";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialUrlError);
  // Correct password but the email was never verified: finish verification with the emailed code.
  const [pendingEmail, setPendingEmail] = useState("");
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [initiatingUserId, setInitiatingUserId] = useState<string | null>(null);
  const [isOAuthLoading, setIsOAuthLoading] = useState(false);
  const [isSignOutLoading, setIsSignOutLoading] = useState(false);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const errorParam = querySelection.error;
    if (errorParam === 'profile_unavailable') {
      setProfileUnavailable(true);
    } else if (errorParam === 'auth_failed' || errorParam === 'google_not_configured') {
      const msg = googleError(errorParam);
      if (msg) {
        setError(msg);
      }
    }
  }, [querySelection.error]);

  const getRedirectUrl = () => {
    return buildMarketingAuthTarget({
      next: querySelection.next,
      program: querySelection.program,
      tier: querySelection.tier,
      modules: querySelection.modules,
      error: querySelection.error,
      locale: activeLocale,
    }, true);
  };

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );

  // Session-bound canonical profile verification, then continue to the target.
  const finishSignedIn = async (authUserId: string, newlyVerified = false) => {
    setInitiatingUserId(authUserId);

    const profileResult = await completeMarketingProfileAction();
    if (!isCompletionSuccessReceipt(profileResult)) {
      setProfileUnavailable(true);
      setError(t("err_profile_verify"));
      return;
    }

    if (profileResult.userId !== authUserId) {
      setProfileUnavailable(true);
      setError(t("err_identity_verify"));
      return;
    }

    if (newlyVerified) {
      try {
        await recordSignupLeadAction();
      } catch {
        // Lead capture is best effort and never blocks the buyer.
      }
    }

    setPendingEmail("");
    router.push(resolveLmsPostLoginDestination(profileResult.role, getRedirectUrl(), activeLocale));
    router.refresh();
  };

  const confirmationCallbackUrl = () =>
    buildMarketingOAuthCallbackUrl(window.location.origin, getRedirectUrl());

  const handleVerifyCode = async (code: string) => {
    const result = await verifySignupOtp(supabase, pendingEmail, code);
    if (!result.ok) return result.error;
    setError("");
    await finishSignedIn(result.userId, true);
    return null;
  };

  const handleResendCode = () => resendSignupOtp(supabase, pendingEmail, confirmationCallbackUrl());

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setProfileUnavailable(false);
    startTransition(async () => {
      try {
        const signInRes = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (!isSignInReceiptValid(signInRes)) {
          if (isEmailNotConfirmedError((signInRes as { error?: unknown } | null)?.error)) {
            const address = email.trim();
            const failure = await resendSignupOtp(supabase, address, confirmationCallbackUrl());
            // Rate limited means a code was sent moments ago (e.g. right after sign-up): it still works.
            if (failure && failure !== "otp_rate_limit") setError(t(`otp_err_${failure}`));
            setPendingEmail(address);
            setPassword("");
            return;
          }
          setError(t("err_credentials"));
          return;
        }

        await finishSignedIn(signInRes.data.user.id);
      } catch {
        setError(t("err_network"));
      }
    });
  };

  const handleGoogleLogin = async () => {
    setError("");
    setProfileUnavailable(false);
    setIsOAuthLoading(true);
    try {
      const targetUrl = getRedirectUrl();
      const startUrl = buildGoogleOAuthStartUrl({
        flow: 'marketing',
        locale: activeLocale,
        next: targetUrl,
      });
      if (typeof window.location.assign === 'function') {
        window.location.assign(startUrl);
      } else {
        window.location.href = startUrl;
      }
    } catch {
      setError(t("err_google_start"));
      setIsOAuthLoading(false);
    }
  };

  const handleRetryProfile = () => {
    setError("");
    startTransition(async () => {
      try {
        const res = await completeMarketingProfileAction();
        if (!isCompletionSuccessReceipt(res)) {
          setError(t("err_profile_db"));
          return;
        }

        if (initiatingUserId && res.userId !== initiatingUserId) {
          setError(t("err_identity_mismatch"));
          return;
        }

        if (!initiatingUserId) {
          setInitiatingUserId(res.userId);
        }

        setProfileUnavailable(false);
        router.push(resolveLmsPostLoginDestination(res.role, getRedirectUrl(), activeLocale));
        router.refresh();
      } catch {
        setError(t("err_profile_check"));
      }
    });
  };

  const handleSignOut = async () => {
    setIsSignOutLoading(true);
    try {
      const res = await supabase.auth.signOut();
      if (!isSignOutReceiptValid(res)) {
        setError(t("err_signout"));
        return;
      }
      setProfileUnavailable(false);
      setInitiatingUserId(null);
      setError("");
      router.refresh();
    } catch {
      setError(t("err_signout"));
    } finally {
      setIsSignOutLoading(false);
    }
  };

  const recoveryTarget = buildMarketingAuthTarget({ ...querySelection, locale: activeLocale });
  const forgotPasswordBase = activeLocale === 'en' ? '/en/pembeli/lupa-password' : '/pembeli/lupa-password';
  const forgotPasswordHref = recoveryTarget && recoveryTarget !== '/' && recoveryTarget !== '/en'
    ? `${forgotPasswordBase}?next=${encodeURIComponent(recoveryTarget)}`
    : forgotPasswordBase;

  return (
    <MarketingAuthShell variant="login" title={t("login_title")} subtitle={t("login_sub")}>

          {isIdleExpired && (
            <div className="mb-6 p-4 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-2xl flex items-start gap-3 text-left">
              <Clock className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <p className="font-bold">{t("idle_title")}</p>
                <p className="mt-0.5 text-xs text-amber-800">{t("idle_desc")}</p>
              </div>
            </div>
          )}

          {profileUnavailable && (
            <div className="mb-6 p-5 text-sm text-amber-900 bg-amber-50 border-2 border-amber-300 rounded-2xl flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-bold">{t("profile_not_ready")}</p>
                  <p className="mt-1 text-xs text-amber-800 leading-relaxed">
                    {t("profile_not_ready_desc")}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-2 border-t border-amber-200">
                <button
                  type="button"
                  onClick={handleRetryProfile}
                  disabled={isPending || isSignOutLoading}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isPending ? t("checking") : t("retry")}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isPending || isSignOutLoading}
                  className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isSignOutLoading ? t("signing_out") : t("sign_out")}
                </button>
              </div>
            </div>
          )}

          {pendingEmail && !profileUnavailable ? (
            <div className="space-y-6">
              {error && (
                <div role="alert" className="p-4 text-[14px] text-red-600 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg">
                  {error}
                </div>
              )}
              <EmailOtpStep
                email={pendingEmail}
                notice={t("login_unverified")}
                onVerify={handleVerifyCode}
                onResend={handleResendCode}
                onBack={() => { setPendingEmail(""); setError(""); }}
                backLabel={t("otp_back_login")}
                initialCooldown={error ? 0 : undefined}
              />
            </div>
          ) : (
          <div className="space-y-6">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isPending || isOAuthLoading}
              className="w-full h-[54px] flex items-center justify-center gap-3 border-2 border-[var(--color-cream-line)] hover:border-[var(--color-ink)] bg-white rounded-xl text-[var(--color-ink)] font-bold text-[15px] transition-all disabled:opacity-50 hover:bg-slate-50 cursor-pointer shadow-sm"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
              <span>{isOAuthLoading ? t("google_connecting") : t("google_continue")}</span>
            </button>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[var(--color-cream-line)]"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-4 bg-white text-[var(--color-muted)] text-[11px] font-black uppercase tracking-widest">{t("or_email")}</span>
              </div>
            </div>

            <form className="space-y-5" onSubmit={handleLogin}>
              {error && (
                <div className="p-4 text-[14px] text-red-600 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg">
                  {error}
                </div>
              )}
              
              <div className="space-y-2.5">
                <label className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">{t("email")}</label>
                <input 
                  type="email" 
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("email_ph")} 
                  className="w-full h-[54px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-bold placeholder:text-[var(--color-muted)] placeholder:font-medium" 
                  required 
                />
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">{t("password")}</label>
                  <Link
                    href={forgotPasswordHref}
                    className="text-[13px] font-bold text-[var(--color-ink)] hover:text-[var(--color-signal-deep)] hover:underline transition-colors"
                  >
                    {t("forgot")}
                  </Link>
                </div>
                <PasswordInput
                  native
                  id="login-password"
                  name="password"
                  autoComplete="current-password"
                  showLabel={t("show_password")}
                  hideLabel={t("hide_password")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={authInputClass}
                  required
                />
              </div>
              
              <Button 
                type="submit" 
                disabled={isPending}
                className="w-full h-[54px] mt-6 bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-[15px] font-black rounded-full transition-all disabled:opacity-50 disabled:hover:scale-100 focus:ring-4 focus:ring-[var(--color-ink)]/20 cursor-pointer"
              >
                {isPending ? t("processing") : t("login_submit")}
              </Button>
            </form>

            <p className="text-center text-[15px] text-[var(--color-muted)] pt-6 font-medium">
              {t("no_account")}{" "}
              <Link
                href={buildMarketingAuthLink('register', {
                  next: querySelection.next,
                  program: querySelection.program,
                  tier: querySelection.tier,
                  modules: querySelection.modules,
                  locale: activeLocale,
                  error: querySelection.error,
                })}
                className="font-bold text-[var(--color-ink)] hover:bg-[var(--color-signal)] hover:text-[var(--color-ink)] px-2 py-1 rounded transition-colors underline decoration-2 decoration-[var(--color-signal)]/50 underline-offset-4"
              >
                {t("register_now")}
              </Link>
            </p>
          </div>
          )}
    </MarketingAuthShell>
  );
}

export default function MarketingLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)] p-4"><div className="animate-spin h-8 w-8 border-4 border-[var(--color-signal)] border-t-transparent rounded-full"></div></div>}>
      <MarketingLoginForm />
    </Suspense>
  );
}

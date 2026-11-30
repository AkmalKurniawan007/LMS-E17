"use client";

import Link from "next/link";
import { CheckCircle, AlertCircle } from "lucide-react";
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
  isSignUpReceiptValid,
  isSignOutReceiptValid,
  isCompletionSuccessReceipt,
  parseMarketingQueryParams,
  isValidMarketingEmail,
  validateMarketingRegisterInput,
  resolveMarketingSignUpError,
} from "@/lib/marketing-auth-flow";
import { buildGoogleOAuthStartUrl } from "@/lib/google-oauth";
import {
  MARKETING_MIN_PASSWORD,
  isObfuscatedExistingSignUp,
  verifySignupOtp,
  resendSignupOtp,
} from "@/lib/marketing-otp";
import EmailOtpStep from "@/components/marketing/auth/EmailOtpStep";
import { completeMarketingProfileAction, recordSignupLeadAction } from "../auth-actions";

function MarketingRegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === 'en' ? 'en' : 'id') as 'id' | 'en';
  const t = useTranslations('Auth');
  const googleError = (code: string) => t(code === 'google_not_configured' ? 'err_google_not_configured' : 'err_google_failed');

  const querySelection = parseMarketingQueryParams(searchParams);
  const initialUrlError =
    querySelection.error === 'auth_failed' || querySelection.error === 'google_not_configured'
      ? googleError(querySelection.error)
      : "";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialUrlError);
  const [success, setSuccess] = useState("");
  // Set after signUp when Supabase waits for the email code (Confirm email = on).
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

  // The emailed code was verified: bind the profile, record the lead, continue.
  const finishSignedIn = async (authUserId: string, safeRedirect: string) => {
    setInitiatingUserId(authUserId);

    // Auth already succeeded. Stay in recovery even if this action's transport rejects.
    setProfileUnavailable(true);
    const profileResult = await completeMarketingProfileAction();
    if (!isCompletionSuccessReceipt(profileResult) || profileResult.userId !== authUserId) {
      setProfileUnavailable(true);
      setError(t("err_reg_profile"));
      return;
    }

    try {
      await recordSignupLeadAction();
    } catch {
      // Lead capture is best effort and never blocks the buyer.
    }

    setProfileUnavailable(false);
    setPendingEmail("");
    setSuccess(t("reg_success_redirect"));
    setTimeout(() => {
      router.push(resolveLmsPostLoginDestination(profileResult.role, safeRedirect, activeLocale));
      router.refresh();
    }, 1500);
  };

  const handleVerifyCode = async (code: string) => {
    const result = await verifySignupOtp(supabase, pendingEmail, code);
    if (!result.ok) return result.error;
    setError("");
    await finishSignedIn(result.userId, getRedirectUrl());
    return null;
  };

  const handleResendCode = () =>
    resendSignupOtp(
      supabase,
      pendingEmail,
      buildMarketingOAuthCallbackUrl(window.location.origin, getRedirectUrl())
    );

  const handleChangeEmail = () => {
    setPendingEmail("");
    setSuccess("");
    setError("");
    setPassword("");
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    setProfileUnavailable(false);

    const validationError = validateMarketingRegisterInput({
      name,
      email,
      password,
      minPasswordLength: MARKETING_MIN_PASSWORD,
      locale: activeLocale,
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    startTransition(async () => {
      try {
        const safeRedirect = getRedirectUrl();
        const callbackUrl = buildMarketingOAuthCallbackUrl(window.location.origin, safeRedirect);

        const signUpRes = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            // No signup_source: the DB trigger would record a lead before the email is verified.
            // The lead is recorded by recordSignupLeadAction once the code is confirmed.
            data: {
              full_name: name.trim(),
            },
            emailRedirectTo: callbackUrl,
          },
        });

        const validated = isSignUpReceiptValid(signUpRes);
        if (!validated.valid) {
          setError(
            resolveMarketingSignUpError(
              signUpRes,
              undefined,
              activeLocale
            )
          );
          return;
        }

        if (validated.requiresConfirmation) {
          // Confirmed address already registered: Supabase hides it behind an empty identity list.
          if (isObfuscatedExistingSignUp(signUpRes)) {
            setError(t("err_email_registered"));
            return;
          }
          setPendingEmail(email.trim());
          setSuccess(t("reg_confirm_email"));
          return;
        }

        // Auth returned a session without the required email-code step.
        const signedOut = await supabase.auth.signOut({ scope: 'local' }).then(isSignOutReceiptValid, () => false);
        const message = t('err_signup_verification_unavailable');
        setError(signedOut ? message : `${message} ${t('err_signout')}`);
      } catch {
        setError(t("err_reg_unexpected"));
      }
    });
  };

  const handleGoogleSignup = async () => {
    setError("");
    setSuccess("");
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
      setError(t("err_reg_google_start"));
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
          setError(t("err_identity_verify"));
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
      setPendingEmail("");
      setSuccess("");
      setError("");
      router.refresh();
    } catch {
      setError(t("err_signout"));
    } finally {
      setIsSignOutLoading(false);
    }
  };

  return (
    <MarketingAuthShell variant="register" title={t("register_title")} subtitle={t("register_sub")}>

          {profileUnavailable ? (
            <div className="space-y-6">
              <div className="p-6 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-6 h-6 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display italic uppercase text-lg font-black tracking-tight text-amber-900">
                      {t("profile_unverified")}
                    </h3>
                    <p className="text-sm font-medium text-amber-800 mt-1 leading-relaxed">
                      {t("profile_unverified_desc")}
                    </p>
                  </div>
                </div>

                {error && (
                  <div className="p-3 text-[13px] text-red-600 bg-red-50 border border-red-200 font-bold rounded-lg">
                    {error}
                  </div>
                )}

                <div className="pt-2 flex flex-col gap-2.5">
                  <Button
                    type="button"
                    onClick={handleRetryProfile}
                    disabled={isPending || isSignOutLoading}
                    className="w-full h-12 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isPending ? t("checking") : t("retry")}
                  </Button>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={isPending || isSignOutLoading}
                    className="w-full h-12 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 font-bold rounded-xl transition-colors cursor-pointer disabled:opacity-50 text-sm"
                  >
                    {isSignOutLoading ? t("processing") : t("sign_out")}
                  </button>
                </div>
              </div>
            </div>
          ) : pendingEmail ? (
            <div className="space-y-6">
              {success && (
                <div role="status" className="p-4 text-[14px] text-emerald-800 bg-emerald-50 border-l-4 border-emerald-500 font-bold rounded-r-lg flex items-start gap-2">
                  <CheckCircle className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" />
                  <span>{success}</span>
                </div>
              )}
              {error && (
                <div role="alert" className="p-4 text-[14px] text-red-600 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg">
                  {error}
                </div>
              )}
              <EmailOtpStep
                email={pendingEmail}
                onVerify={handleVerifyCode}
                onResend={handleResendCode}
                onBack={handleChangeEmail}
              />
            </div>
          ) : (
            <div className="space-y-6">
            <button
              type="button"
              onClick={handleGoogleSignup}
              disabled={isPending || isOAuthLoading}
              className="w-full h-[54px] flex items-center justify-center gap-3 border-2 border-[var(--color-cream-line)] hover:border-[var(--color-ink)] bg-white rounded-xl text-[var(--color-ink)] font-bold text-[15px] transition-all disabled:opacity-50 hover:bg-slate-50 cursor-pointer shadow-sm"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
              </svg>
              <span>{isOAuthLoading ? t("google_connecting") : t("google_register")}</span>
            </button>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[var(--color-cream-line)]"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-4 bg-white text-[var(--color-muted)] text-[11px] font-black uppercase tracking-widest">{t("or_email")}</span>
              </div>
            </div>

            <form className="space-y-5" onSubmit={handleRegister}>
              {error && (
                <div className="p-4 text-[14px] text-red-600 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg">
                  {error}
                </div>
              )}
              {success && (
                <div className="p-4 text-[14px] text-emerald-800 bg-emerald-50 border-l-4 border-emerald-500 font-bold rounded-r-lg flex items-start gap-2">
                  <CheckCircle className="w-5 h-5 shrink-0 text-emerald-600 mt-0.5" />
                  <span>{success}</span>
                </div>
              )}
              
              <div className="space-y-2.5">
                <label htmlFor="register-name" className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">{t("full_name")}</label>
                <input 
                  id="register-name"
                  type="text" 
                  autoComplete="name"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("name_ph")} 
                  className="w-full h-[54px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-bold placeholder:text-[var(--color-muted)] placeholder:font-medium" 
                  required 
                />
              </div>

              <div className="space-y-2.5">
                <label htmlFor="register-email" className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">{t("email")}</label>
                <input 
                  id="register-email"
                  type="email" 
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={254}
                  placeholder={t("email_ph")} 
                  className="w-full h-[54px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-bold placeholder:text-[var(--color-muted)] placeholder:font-medium" 
                  required 
                />
                {email.trim().length > 0 && !isValidMarketingEmail(email) && (
                  <p className="text-xs font-semibold text-rose-600">
                    {t("email_invalid")}
                  </p>
                )}
              </div>

              <div className="space-y-2.5">
                <label htmlFor="register-password" className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">{t("password")}</label>
                <PasswordInput
                  native
                  id="register-password"
                  name="password"
                  autoComplete="new-password"
                  showLabel={t("show_password")}
                  hideLabel={t("hide_password")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("password_ph")}
                  minLength={MARKETING_MIN_PASSWORD}
                  maxLength={128}
                  className={authInputClass}
                  required
                />
                {password.length > 0 && password.length < MARKETING_MIN_PASSWORD && (
                  <p className="text-xs font-semibold text-rose-600">
                    {t("password_min")}
                  </p>
                )}
              </div>
              
              <Button 
                type="submit" 
                disabled={isPending}
                className="w-full h-[54px] mt-6 bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-[15px] font-black rounded-full transition-all disabled:opacity-50 disabled:hover:scale-100 focus:ring-4 focus:ring-[var(--color-ink)]/20 cursor-pointer"
              >
                {isPending ? t("processing") : t("register_submit")}
              </Button>
            </form>

            <p className="text-center text-[15px] text-[var(--color-muted)] pt-6 font-medium">
              {t("have_account")}{" "}
              <Link
                href={buildMarketingAuthLink('login', {
                  next: querySelection.next,
                  program: querySelection.program,
                  tier: querySelection.tier,
                  modules: querySelection.modules,
                  locale: activeLocale,
                  error: querySelection.error,
                })}
                className="font-bold text-[var(--color-ink)] hover:bg-[var(--color-signal)] hover:text-[var(--color-ink)] px-2 py-1 rounded transition-colors underline decoration-2 decoration-[var(--color-signal)]/50 underline-offset-4"
              >
                {t("login_here")}
              </Link>
            </p>
          </div>
          )}
    </MarketingAuthShell>
  );
}

export default function MarketingRegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)] p-4"><div className="animate-spin h-8 w-8 border-4 border-[var(--color-signal)] border-t-transparent rounded-full"></div></div>}>
      <MarketingRegisterForm />
    </Suspense>
  );
}

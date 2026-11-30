"use client";

import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Mail, Lock, User, ArrowRight, AlertCircle, CheckCircle } from "lucide-react";
import { formatPrice } from "../data/marketing-data";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { sanitizeMarketingReturnPath } from "@/lib/marketing-return-path";
import {
  buildMarketingAuthTarget,
  buildMarketingOAuthCallbackUrl,
  isSignInReceiptValid,
  isSignUpReceiptValid,
  isSignOutReceiptValid,
  isCompletionSuccessReceipt,
  parseMarketingQueryParams,
  reconcileModalBasket,
  isValidMarketingEmail,
  validateMarketingRegisterInput,
  resolveMarketingSignUpError,
} from "@/lib/marketing-auth-flow";
import { buildGoogleOAuthStartUrl } from "@/lib/google-oauth";
import {
  MARKETING_MIN_PASSWORD,
  isEmailNotConfirmedError,
  isObfuscatedExistingSignUp,
  verifySignupOtp,
  resendSignupOtp,
} from "@/lib/marketing-otp";
import EmailOtpStep from "@/components/marketing/auth/EmailOtpStep";
import { resolveLmsPostLoginDestination } from "@/lib/lms-auth-redirect";
import { completeMarketingProfileAction, recordSignupLeadAction } from "@/app/[locale]/(marketing)/pembeli/auth-actions";

interface CheckoutLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  trigger?: HTMLButtonElement | null;
  program?: { id: string; name?: string; slug?: string };
  tier?: { type?: string; tier_type?: string; label?: string; price?: number };
  modules?: string | null;
  next?: string | null;
}

function getTabStops(dialog: HTMLElement) {
  return Array.from(dialog.querySelectorAll<HTMLElement>("button, input, a[href], select, textarea, [tabindex]"))
    .filter((element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.getClientRects().length > 0);
}

export default function CheckoutLoginModal({
  isOpen,
  onClose,
  trigger,
  program,
  tier,
  modules: modulesProp,
  next: nextProp,
}: CheckoutLoginModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profileUnavailable, setProfileUnavailable] = useState(false);
  const [initiatingUserId, setInitiatingUserId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Address waiting for its emailed sign-up code (new account or unverified login).
  const [pendingEmail, setPendingEmail] = useState("");
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === "en" ? "en" : "id") as "id" | "en";
  const t = useTranslations("Auth");
  const dialogRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const titleId = `${id}-title`;
  const errorId = `${id}-error`;
  const emailHintId = `${id}-email-hint`;
  const hasInvalidEmail = mode === "register" && email.trim().length > 0 && !isValidMarketingEmail(email);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    const { ownerDocument } = dialog;
    const previous = ownerDocument.activeElement;
    dialog.inert = false;
    (getTabStops(dialog)[0] ?? dialog).focus();

    return () => {
      // AnimatePresence keeps the exiting panel in the DOM during its animation.
      dialog.inert = true;
      const HTMLElement = ownerDocument.defaultView?.HTMLElement;
      if (!HTMLElement) return;
      const target = [trigger, previous].find((element) =>
        element instanceof HTMLElement && element.ownerDocument === ownerDocument && element.isConnected &&
        element !== ownerDocument.body && !dialog.contains(element) && !element.matches(":disabled")
      );
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    };
  }, [isOpen, trigger]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    const { ownerDocument } = dialog;

    // The OTP/profile view can replace the control that had focus.
    if (!dialog.contains(ownerDocument.activeElement)) (getTabStops(dialog)[0] ?? dialog).focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "Tab") {
        const stops = getTabStops(dialog);
        const boundary = event.shiftKey ? stops.at(-1) : stops[0];
        const active = ownerDocument.activeElement;
        const edge = event.shiftKey ? stops[0] : stops.at(-1);
        if (active === edge || !stops.some((stop) => stop === active)) {
          event.preventDefault();
          (boundary ?? dialog).focus();
        }
      }
    };

    // A child can disable its focused control while submitting; still catch Tab/Escape.
    ownerDocument.addEventListener("keydown", handleKeyDown);
    return () => ownerDocument.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isLoading, onClose, pendingEmail, profileUnavailable]);

  const getModalTarget = () => {
    const querySelection = parseMarketingQueryParams(searchParams);
    const basket = reconcileModalBasket(modulesProp, querySelection);
    const selectedTierType = tier ? tier.tier_type || tier.type : querySelection.tier;
    const programId = (program as any)?.slug || program?.id || querySelection.program;
    const effectiveNext = nextProp !== undefined ? nextProp : querySelection.next;

    return buildMarketingAuthTarget({
      next: effectiveNext,
      program: programId,
      tier: selectedTierType,
      modules: basket.modules,
      error: basket.error || querySelection.error,
      locale: activeLocale,
    }, true);
  };

  // Session active: bind the profile, optionally record the new lead, then continue to payment.
  const finishSignedIn = async (authUserId: string, newlyVerified: boolean, profileErrorKey: string) => {
    setInitiatingUserId(authUserId);
    // Auth succeeded: a rejected completion transport must not expose signup again.
    setProfileUnavailable(true);

    const profileResult = await completeMarketingProfileAction();
    if (!isCompletionSuccessReceipt(profileResult) || profileResult.userId !== authUserId) {
      setProfileUnavailable(true);
      setError(t(profileErrorKey));
      return;
    }

    if (newlyVerified) {
      try {
        await recordSignupLeadAction();
      } catch {
        // Lead capture is best effort and never blocks checkout.
      }
    }

    setProfileUnavailable(false);
    setPendingEmail("");
    onClose();
    router.push(resolveLmsPostLoginDestination(profileResult.role, getModalTarget(), activeLocale));
  };

  const callbackUrl = () => buildMarketingOAuthCallbackUrl(window.location.origin, getModalTarget());

  const handleVerifyCode = async (code: string) => {
    const { createClient } = await import("@/utils/supabase/client");
    const result = await verifySignupOtp(createClient(), pendingEmail, code);
    if (!result.ok) return result.error;
    setError(null);
    setSuccessMessage(null);
    await finishSignedIn(result.userId, true, "err_profile_system");
    return null;
  };

  const handleResendCode = async () => {
    const { createClient } = await import("@/utils/supabase/client");
    return resendSignupOtp(createClient(), pendingEmail, callbackUrl());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setProfileUnavailable(false);
    setSuccessMessage(null);

    try {
      const { createClient } = await import("@/utils/supabase/client");
      const supabase = createClient();
      const safeTarget = getModalTarget();

      if (mode === "login") {
        const signInRes = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (!isSignInReceiptValid(signInRes)) {
          if (isEmailNotConfirmedError((signInRes as { error?: unknown } | null)?.error)) {
            const address = email.trim();
            const failure = await resendSignupOtp(supabase, address, callbackUrl());
            // Rate limited means a code was sent moments ago: that code still works.
            if (failure && failure !== "otp_rate_limit") setError(t(`otp_err_${failure}`));
            setSuccessMessage(t("login_unverified"));
            setPendingEmail(address);
            setPassword("");
            return;
          }
          setError(t("err_credentials"));
          return;
        }

        await finishSignedIn(signInRes.data.user.id, false, "err_profile_verify");
      } else {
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

        const callbackUrl = buildMarketingOAuthCallbackUrl(window.location.origin, safeTarget);
        const signUpRes = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            // No signup_source: the lead is recorded only after the email code is verified.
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
              t("err_modal_signup"),
              activeLocale
            )
          );
          return;
        }

        if (validated.requiresConfirmation) {
          if (isObfuscatedExistingSignUp(signUpRes)) {
            setError(t("err_email_registered"));
            return;
          }
          setSuccessMessage(t("modal_confirm_email"));
          setPendingEmail(email.trim());
          return;
        }

        // Auth returned a session without the required email-code step.
        const signedOut = await supabase.auth.signOut({ scope: 'local' }).then(isSignOutReceiptValid, () => false);
        const message = t('err_signup_verification_unavailable');
        setError(signedOut ? message : `${message} ${t('err_signout')}`);
      }
    } catch {
      setError(t("err_unexpected"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    setProfileUnavailable(false);
    setSuccessMessage(null);
    try {
      const safeTarget = getModalTarget();
      const startUrl = buildGoogleOAuthStartUrl({
        flow: "marketing",
        locale: activeLocale,
        next: safeTarget,
      });
      if (typeof window.location.assign === "function") {
        window.location.assign(startUrl);
      } else {
        window.location.href = startUrl;
      }
    } catch {
      setError(t("err_google_login_start"));
      setIsLoading(false);
    }
  };

  const handleRetryProfile = async () => {
    setError(null);
    setIsLoading(true);
    try {
      const res = await completeMarketingProfileAction();
      if (!isCompletionSuccessReceipt(res)) {
        setError(t("err_profile_later"));
        return;
      }

      if (initiatingUserId && res.userId !== initiatingUserId) {
        setError(t("err_identity_signout"));
        return;
      }

      if (!initiatingUserId) {
        setInitiatingUserId(res.userId);
      }

      setProfileUnavailable(false);
      onClose();
      router.push(resolveLmsPostLoginDestination(res.role, getModalTarget(), activeLocale));
    } catch {
      setError(t("err_profile_check"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const { createClient } = await import("@/utils/supabase/client");
      const supabase = createClient();
      const res = await supabase.auth.signOut();
      if (!isSignOutReceiptValid(res)) {
        setError(t("err_signout"));
        setIsLoading(false);
        return;
      }
      setProfileUnavailable(false);
      setInitiatingUserId(null);
      setPendingEmail("");
      setError(null);
    } catch {
      setError(t("err_signout"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleModeChange = (newMode: "login" | "register") => {
    setMode(newMode);
    setError(null);
    setSuccessMessage(null);
    setPendingEmail("");
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
          >
            {/* Close */}
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 z-10 w-8 h-8 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 transition-colors cursor-pointer"
              aria-label={t("close_modal")}
            >
              <X className="w-4 h-4" />
            </button>

            {/* Left: Order summary */}
            <div className="bg-slate-50 p-8 md:p-10 md:w-5/12 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col justify-center">
              <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-6">
                {t("order_summary")}
              </h3>

              {program && tier ? (
                <div className="bg-white p-6 rounded-xl border border-slate-100 mb-6">
                  <h4 className="font-bold text-slate-900 text-lg leading-tight mb-1">
                    {program.name}
                  </h4>
                  <p className="text-orange-600 font-semibold text-sm mb-4">
                    {t("package")}: {tier.label}
                  </p>
                  <div className="pt-4 border-t border-slate-100 flex items-end justify-between">
                    <span className="text-slate-500 text-sm">{t("total")}</span>
                    <span className="font-extrabold text-slate-900 text-xl">
                      {formatPrice(tier.price || 0)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="bg-white p-6 rounded-xl border border-slate-100 mb-6 text-center text-slate-500">
                  {t("no_program")}
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sm text-slate-600">
                  <Lock className="w-4 h-4 text-emerald-500" />
                  {t("secure_payment")}
                </div>
              </div>
            </div>

            {/* Right: Form / Partial Profile State */}
            <div className="p-8 md:p-10 md:w-7/12 flex flex-col justify-center">
              {profileUnavailable ? (
                <div className="space-y-6">
                  <div>
                    <h2 id={titleId} className="text-2xl font-extrabold text-slate-900 mb-1.5">
                      {t("profile_unverified")}
                    </h2>
                    <p className="text-slate-500 text-sm">
                      {t("modal_profile_desc")}
                    </p>
                  </div>

                  {error && (
                    <div role="alert" className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                      <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}

                  <div className="space-y-3 pt-2">
                    <button
                      type="button"
                      onClick={handleRetryProfile}
                      disabled={isLoading}
                      className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white py-3.5 rounded-lg font-semibold text-sm hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isLoading ? t("checking") : t("retry")}
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      disabled={isLoading}
                      className="w-full flex items-center justify-center gap-2 bg-white border border-slate-200 text-slate-700 py-3 rounded-lg font-medium text-sm hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {t("sign_out")}
                    </button>
                  </div>
                </div>
              ) : pendingEmail ? (
                <div className="space-y-5">
                  <div>
                    <h2 id={titleId} className="text-2xl font-extrabold text-slate-900 mb-1.5">
                      {t("otp_title")}
                    </h2>
                    {successMessage && (
                      <p role="status" className="text-sm text-emerald-800 font-semibold">{successMessage}</p>
                    )}
                  </div>
                  {error && (
                    <div role="alert" className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
                      <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}
                  <EmailOtpStep
                    email={pendingEmail}
                    onVerify={handleVerifyCode}
                    onResend={handleResendCode}
                    onBack={() => {
                      setPendingEmail("");
                      setError(null);
                      setSuccessMessage(null);
                    }}
                    initialCooldown={error ? 0 : undefined}
                  />
                </div>
              ) : (
                <>
                  <div className="mb-7">
                    <h2 id={titleId} className="text-2xl font-extrabold text-slate-900 mb-1.5">
                      {mode === "login" ? t("modal_login_title") : t("modal_register_title")}
                    </h2>
                    <p className="text-slate-500 text-sm">
                      {mode === "login"
                        ? t("modal_login_sub")
                        : t("modal_register_sub")}
                    </p>
                  </div>

                  {/* Tabs */}
                  <div className="flex p-1 bg-slate-100 rounded-lg mb-7">
                    <button
                      type="button"
                      onClick={() => handleModeChange("login")}
                      className={`flex-1 py-2 text-sm font-semibold rounded-md transition-all cursor-pointer ${
                        mode === "login"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {t("tab_login")}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleModeChange("register")}
                      className={`flex-1 py-2 text-sm font-semibold rounded-md transition-all cursor-pointer ${
                        mode === "register"
                          ? "bg-white text-slate-900 shadow-sm"
                          : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {t("tab_register")}
                    </button>
                  </div>

                  {/* Error Banner */}
                  {error && (
                    <div id={errorId} role="alert" className="flex items-start gap-2.5 bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-4">
                      <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                      <p className="text-sm text-red-700">{error}</p>
                    </div>
                  )}

                  {/* Success Banner */}
                  {successMessage && (
                    <div className="flex items-start gap-2.5 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-3 mb-4">
                      <CheckCircle className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <p className="text-sm text-emerald-800">{successMessage}</p>
                    </div>
                  )}

                  <form onSubmit={handleSubmit} className="space-y-4" aria-describedby={error ? errorId : undefined}>
                    {mode === "register" && (
                      <div>
                        <label htmlFor={`${id}-name`} className="block text-sm font-medium text-slate-700 mb-1.5">
                          {t("full_name")}
                        </label>
                        <div className="relative">
                          <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                          <input
                            id={`${id}-name`}
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-200 transition-all outline-none text-sm"
                            placeholder={t("name_ph")}
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label htmlFor={`${id}-email`} className="block text-sm font-medium text-slate-700 mb-1.5">
                        {t("email_short")}
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          id={`${id}-email`}
                          type="email"
                          aria-invalid={hasInvalidEmail || undefined}
                          aria-describedby={hasInvalidEmail ? emailHintId : undefined}
                          required
                          maxLength={254}
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-200 transition-all outline-none text-sm"
                          placeholder={t("email_ph")}
                        />
                      </div>
                      {hasInvalidEmail && (
                        <p id={emailHintId} className="text-xs font-medium text-rose-600 mt-1">
                          {t("email_invalid")}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor={`${id}-password`} className="block text-sm font-medium text-slate-700 mb-1.5">
                        {t("password_label")}
                      </label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                        <input
                          id={`${id}-password`}
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 rounded-lg border border-slate-200 bg-white focus:border-slate-400 focus:ring-2 focus:ring-slate-200 transition-all outline-none text-sm"
                          placeholder={t("password_ph8")}
                          autoComplete={mode === "login" ? "current-password" : "new-password"}
                          minLength={mode === "register" ? MARKETING_MIN_PASSWORD : undefined}
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white py-3.5 rounded-lg font-semibold text-sm hover:bg-slate-800 transition-colors mt-2 disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isLoading ? (
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <>
                          {mode === "login" ? t("modal_submit_login") : t("modal_submit_register")}
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </form>

                  <div className="mt-6 flex items-center gap-4">
                    <div className="h-px bg-slate-200 flex-1" />
                    <span className="text-xs font-medium text-slate-400">{t("or_upper")}</span>
                    <div className="h-px bg-slate-200 flex-1" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={isLoading}
                    className="mt-5 w-full flex items-center justify-center gap-3 bg-white border border-slate-200 text-slate-700 py-3 rounded-lg font-medium text-sm hover:bg-slate-50 transition-colors disabled:opacity-70 cursor-pointer"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    {t("google_continue")}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

"use client";

import Link from "next/link";
import { ArrowLeft, KeyRound, AlertCircle, CheckCircle } from "lucide-react";
import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { createClient } from "@/utils/supabase/client";
import { buildMarketingAuthLink } from "@/lib/marketing-return-path";
import {
  buildMarketingAuthTarget,
  isValidMarketingEmail,
  parseMarketingQueryParams,
} from "@/lib/marketing-auth-flow";
import {
  MARKETING_MIN_PASSWORD,
  OTP_RESEND_COOLDOWN_SECONDS,
  isOtpCodeFormat,
  isValidNewPassword,
  normalizeOtpCode,
  updateSessionPassword,
  verifyRecoveryOtp,
} from "@/lib/marketing-otp";
import { requestRecoveryCodeAction } from "./actions";

type Step = "email" | "code" | "password" | "done";

const inputClass =
  "w-full h-[54px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-bold placeholder:text-[var(--color-muted)] placeholder:font-medium";
const labelClass = "text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]";
const buttonClass =
  "w-full h-[54px] bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-[15px] font-black rounded-full transition-all disabled:opacity-50 focus:outline-none focus:ring-4 focus:ring-[var(--color-ink)]/20 cursor-pointer";

function MarketingForgotPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === "en" ? "en" : "id") as "id" | "en";
  const t = useTranslations("Auth");
  const homeHref = activeLocale === "en" ? "/en" : "/";

  const querySelection = parseMarketingQueryParams(searchParams);
  const target = buildMarketingAuthTarget({
    next: querySelection.next,
    program: querySelection.program,
    tier: querySelection.tier,
    modules: querySelection.modules,
    error: querySelection.error,
    locale: activeLocale,
  });
  const loginHref = buildMarketingAuthLink("login", {
    next: querySelection.next,
    program: querySelection.program,
    tier: querySelection.tier,
    modules: querySelection.modules,
    locale: activeLocale,
  });

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [verifiedUserId, setVerifiedUserId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c: number) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const sendCode = async (address: string): Promise<boolean> => {
    const res = await requestRecoveryCodeAction(address, target, activeLocale);
    if (res.status === "request_accepted") {
      setCooldown(OTP_RESEND_COOLDOWN_SECONDS);
      return true;
    }
    if (res.status === "rate_limited") {
      // A code was requested moments ago; it is still valid.
      setCooldown(OTP_RESEND_COOLDOWN_SECONDS);
      setError(t("otp_err_otp_rate_limit"));
      return true;
    }
    setError(t(res.status === "validation_error" ? "email_invalid" : "fp_err_unavailable"));
    return false;
  };

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const address = email.trim();
    if (!isValidMarketingEmail(address)) {
      setError(t("email_invalid"));
      return;
    }
    setBusy(true);
    try {
      if (await sendCode(address)) {
        setEmail(address);
        setStep("code");
      }
    } catch {
      setError(t("fp_err_unavailable"));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || busy) return;
    setError("");
    setInfo("");
    setBusy(true);
    try {
      if (await sendCode(email)) {
        setCode("");
        setInfo(t("otp_resent"));
      }
    } catch {
      setError(t("fp_err_unavailable"));
    } finally {
      setBusy(false);
    }
  };

  const passwordProblem = (): string => {
    if (!isValidNewPassword(password)) return t("password_min");
    if (password !== confirm) return t("fp_mismatch");
    return "";
  };

  const savePassword = async (userId: string) => {
    const failure = await updateSessionPassword(createClient(), password, userId);
    if (failure) {
      // The code is used up, but this browser is now signed in: only the password is asked again.
      setStep("password");
      setError(t(`otp_err_${failure}`));
      return;
    }
    setStep("done");
    setInfo(t("fp_done"));
    setTimeout(() => {
      router.push(target);
      router.refresh();
    }, 1500);
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const token = normalizeOtpCode(code);
    if (!isOtpCodeFormat(token)) {
      setError(t("otp_format"));
      return;
    }
    const problem = passwordProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      const result = await verifyRecoveryOtp(createClient(), email, token);
      if (!result.ok) {
        setError(t(`otp_err_${result.error}`));
        return;
      }
      setVerifiedUserId(result.userId);
      await savePassword(result.userId);
    } catch {
      setError(t("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordOnly = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const problem = passwordProblem();
    if (problem) {
      setError(problem);
      return;
    }
    if (!verifiedUserId) {
      setStep("email");
      return;
    }
    setBusy(true);
    try {
      await savePassword(verifiedUserId);
    } catch {
      setError(t("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  const passwordFields = (
    <>
      <div className="space-y-2.5">
        <label htmlFor="fp-password" className={labelClass}>{t("fp_new_password")}</label>
        <input
          id="fp-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("password_ph")}
          minLength={MARKETING_MIN_PASSWORD}
          maxLength={128}
          className={inputClass}
          required
        />
      </div>
      <div className="space-y-2.5">
        <label htmlFor="fp-confirm" className={labelClass}>{t("fp_confirm_password")}</label>
        <input
          id="fp-confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          maxLength={128}
          className={inputClass}
          required
        />
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-white font-sans flex items-center justify-center p-6 relative">
      <Link
        href={loginHref}
        className="absolute top-6 left-6 flex items-center gap-2 text-[13px] font-bold text-[var(--color-ink)] hover:text-[var(--color-signal-deep)] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> {t("fp_back_login")}
      </Link>

      <div className="w-full max-w-[420px] py-16">
        <div className="text-center mb-8 flex flex-col items-center">
          <Link href={homeHref} className="inline-flex items-center gap-2 transition-opacity hover:opacity-80 mb-8">
            <span className="bg-[var(--color-signal)] text-[var(--color-ink)] font-black text-[18px] px-2 py-0.5 rounded italic">E17</span>
            <span className="text-[var(--color-ink)] font-display italic font-black text-2xl tracking-tight uppercase">Course</span>
          </Link>
          <span className="w-12 h-12 rounded-full bg-[var(--color-paper)] border border-[var(--color-cream-line)] flex items-center justify-center mb-4">
            <KeyRound className="w-5 h-5 text-[var(--color-ink)]" aria-hidden />
          </span>
          <h1 className="font-display italic uppercase text-[34px] font-black text-[var(--color-ink)] mb-2 tracking-tight leading-[1]">
            {step === "email" ? t("fp_title") : t("fp_code_title")}
          </h1>
          <p className="text-[var(--color-muted)] text-[15px] font-medium">
            {step === "email" ? t("fp_sub") : step === "password" ? t("fp_password_only") : step === "code" ? t("fp_code_sub") : ""}
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-5 p-4 text-[14px] text-red-700 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>{error}</span>
          </div>
        )}
        {info && (
          <div role="status" className="mb-5 p-4 text-[14px] text-emerald-800 bg-emerald-50 border-l-4 border-emerald-500 font-bold rounded-r-lg flex items-start gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>{info}</span>
          </div>
        )}

        {step === "email" && (
          <form className="space-y-5" onSubmit={handleRequest} noValidate>
            <div className="space-y-2.5">
              <label htmlFor="fp-email" className={labelClass}>{t("email")}</label>
              <input
                id="fp-email"
                type="email"
                autoComplete="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("email_ph")}
                className={inputClass}
                required
              />
            </div>
            <button type="submit" disabled={busy} className={buttonClass}>
              {busy ? t("processing") : t("fp_send")}
            </button>
          </form>
        )}

        {step === "code" && (
          <form className="space-y-5" onSubmit={handleVerify} noValidate>
            <p className="text-[14px] text-[var(--color-ink)] leading-relaxed">
              {t("fp_sent")} <span className="font-bold break-all">{email}</span>.{" "}
              <span className="text-[var(--color-muted)]">{t("otp_spam_hint")}</span>
            </p>
            <div className="space-y-2.5">
              <label htmlFor="fp-code" className={labelClass}>{t("otp_label")}</label>
              <input
                id="fp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={12}
                value={code}
                onChange={(e) => setCode(normalizeOtpCode(e.target.value))}
                placeholder="123456"
                className={`${inputClass} text-[22px] tracking-[0.4em] text-center`}
                required
              />
            </div>
            {passwordFields}
            <button type="submit" disabled={busy} className={buttonClass}>
              {busy ? t("processing") : t("fp_submit")}
            </button>
            <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
              <button
                type="button"
                onClick={handleResend}
                disabled={busy || cooldown > 0}
                className="font-bold text-[var(--color-ink)] underline decoration-2 decoration-[var(--color-signal)]/60 underline-offset-4 disabled:no-underline disabled:text-[var(--color-muted)] disabled:cursor-not-allowed cursor-pointer"
              >
                {cooldown > 0 ? t("otp_resend_in", { seconds: cooldown }) : t("otp_resend")}
              </button>
              <button
                type="button"
                onClick={() => { setStep("email"); setCode(""); setError(""); setInfo(""); }}
                disabled={busy}
                className="font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)] disabled:opacity-50 cursor-pointer"
              >
                {t("otp_change_email")}
              </button>
            </div>
          </form>
        )}

        {step === "password" && (
          <form className="space-y-5" onSubmit={handlePasswordOnly} noValidate>
            {passwordFields}
            <button type="submit" disabled={busy} className={buttonClass}>
              {busy ? t("processing") : t("fp_submit")}
            </button>
          </form>
        )}

        {step === "email" && (
          <p className="text-center text-[15px] text-[var(--color-muted)] pt-8 font-medium">
            {t("fp_remember")}{" "}
            <Link
              href={loginHref}
              className="font-bold text-[var(--color-ink)] hover:bg-[var(--color-signal)] px-2 py-1 rounded transition-colors underline decoration-2 decoration-[var(--color-signal)]/50 underline-offset-4"
            >
              {t("login_here")}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default function MarketingForgotPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)] p-4"><div className="animate-spin h-8 w-8 border-4 border-[var(--color-signal)] border-t-transparent rounded-full"></div></div>}>
      <MarketingForgotPasswordForm />
    </Suspense>
  );
}

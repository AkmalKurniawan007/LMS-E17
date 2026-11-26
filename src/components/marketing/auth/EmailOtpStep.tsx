"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { MailCheck, AlertCircle, CheckCircle } from "lucide-react";
import {
  normalizeOtpCode,
  isOtpCodeFormat,
  OTP_RESEND_COOLDOWN_SECONDS,
  type AuthEmailErrorKey,
} from "@/lib/marketing-otp";

export interface EmailOtpStepProps {
  /** Address the code was sent to (shown to the user). */
  email: string;
  /** Optional short notice above the form, e.g. "your email is not verified yet". */
  notice?: string;
  /** Resolves null on success, otherwise an error key (Auth.otp_err_<key>). */
  onVerify: (code: string) => Promise<AuthEmailErrorKey | null>;
  /** Sends the code again. Resolves null on success. */
  onResend?: () => Promise<AuthEmailErrorKey | null>;
  onBack?: () => void;
  backLabel?: string;
  submitLabel?: string;
  /** Seconds before "send again" is enabled (the first email was just sent). */
  initialCooldown?: number;
}

/** Shared "enter the 6-digit code from your email" step for the marketing site. */
export default function EmailOtpStep({
  email,
  notice,
  onVerify,
  onResend,
  onBack,
  backLabel,
  submitLabel,
  initialCooldown = OTP_RESEND_COOLDOWN_SECONDS,
}: EmailOtpStepProps) {
  const t = useTranslations("Auth");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(initialCooldown);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c: number) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const token = normalizeOtpCode(code);
    if (!isOtpCodeFormat(token)) {
      setError(t("otp_format"));
      return;
    }
    setBusy(true);
    try {
      const failure = await onVerify(token);
      if (failure) setError(t(`otp_err_${failure}`));
    } catch {
      setError(t("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    if (!onResend || cooldown > 0 || busy) return;
    setError("");
    setInfo("");
    setBusy(true);
    try {
      const failure = await onResend();
      if (failure) {
        setError(t(`otp_err_${failure}`));
        if (failure === "otp_rate_limit") setCooldown(OTP_RESEND_COOLDOWN_SECONDS);
      } else {
        setCode("");
        setInfo(t("otp_resent"));
        setCooldown(OTP_RESEND_COOLDOWN_SECONDS);
      }
    } catch {
      setError(t("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-xl bg-[var(--color-paper)] border border-[var(--color-cream-line)] flex items-start gap-3">
        <MailCheck className="w-5 h-5 shrink-0 text-[var(--color-ink)] mt-0.5" aria-hidden />
        <div className="text-[14px] text-[var(--color-ink)] leading-relaxed">
          {notice && <p className="font-bold mb-1">{notice}</p>}
          <p>
            {t("otp_sent_to")} <span className="font-bold break-all">{email}</span>
          </p>
          <p className="text-[13px] text-[var(--color-muted)] mt-1">{t("otp_spam_hint")}</p>
        </div>
      </div>

      <form className="space-y-4" onSubmit={handleVerify} noValidate>
        {error && (
          <div role="alert" className="p-3 text-[14px] text-red-700 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>{error}</span>
          </div>
        )}
        {info && (
          <div role="status" className="p-3 text-[14px] text-emerald-800 bg-emerald-50 border-l-4 border-emerald-500 font-bold rounded-r-lg flex items-start gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>{info}</span>
          </div>
        )}

        <div className="space-y-2">
          <label htmlFor="email-otp-code" className="text-[13px] font-black uppercase tracking-wider text-[var(--color-ink)]">
            {t("otp_label")}
          </label>
          <input
            id="email-otp-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={12}
            value={code}
            onChange={(e) => setCode(normalizeOtpCode(e.target.value))}
            placeholder="123456"
            className="w-full h-[56px] px-4 rounded-xl border-2 border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-4 focus:ring-[var(--color-ink)]/5 transition-all text-[var(--color-ink)] font-black text-[22px] tracking-[0.4em] text-center placeholder:text-[var(--color-muted)]/50 placeholder:font-bold"
            required
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full h-[54px] bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-[15px] font-black rounded-full transition-all disabled:opacity-50 focus:outline-none focus:ring-4 focus:ring-[var(--color-ink)]/20 cursor-pointer"
        >
          {busy ? t("processing") : submitLabel || t("otp_submit")}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
        {onResend ? (
          <button
            type="button"
            onClick={handleResend}
            disabled={busy || cooldown > 0}
            className="font-bold text-[var(--color-ink)] underline decoration-2 decoration-[var(--color-signal)]/60 underline-offset-4 disabled:no-underline disabled:text-[var(--color-muted)] disabled:cursor-not-allowed cursor-pointer"
          >
            {cooldown > 0 ? t("otp_resend_in", { seconds: cooldown }) : t("otp_resend")}
          </button>
        ) : <span />}
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            disabled={busy}
            className="font-semibold text-[var(--color-muted)] hover:text-[var(--color-ink)] disabled:opacity-50 cursor-pointer"
          >
            {backLabel || t("otp_change_email")}
          </button>
        )}
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Mail, KeyRound, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import type { AccountAuthInfo } from "@/lib/marketing-account";
import {
  buildMarketingOAuthCallbackUrl,
  isSignInReceiptValid,
  isValidMarketingEmail,
} from "@/lib/marketing-auth-flow";
import {
  MARKETING_MIN_PASSWORD,
  OTP_RESEND_COOLDOWN_SECONDS,
  isOtpCodeFormat,
  isValidNewPassword,
  normalizeOtpCode,
  resolveAuthEmailErrorKey,
  updateSessionPassword,
  verifyRecoveryOtp,
} from "@/lib/marketing-otp";
import EmailOtpStep from "@/components/marketing/auth/EmailOtpStep";
import { requestRecoveryCodeAction } from "../lupa-password/actions";
import { handleSyncEmail } from "./actions";

const inputClass =
  "w-full h-12 px-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-bold text-[var(--color-ink)]";
const labelClass = "block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]";
const primaryButton =
  "inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-sm font-black transition-all disabled:opacity-50 cursor-pointer";
const linkButton =
  "text-xs font-bold text-[var(--color-ink)] underline decoration-2 decoration-[var(--color-signal)]/60 underline-offset-4 disabled:no-underline disabled:text-[var(--color-muted)] disabled:cursor-not-allowed cursor-pointer";

function Notice({ kind, text }: { kind: "error" | "success"; text: string }) {
  if (!text) return null;
  return kind === "error" ? (
    <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm flex items-start gap-2">
      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden /> <span>{text}</span>
    </div>
  ) : (
    <div role="status" className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start gap-2">
      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden /> <span>{text}</span>
    </div>
  );
}

export default function AccountSecurityClient({ auth }: { auth: AccountAuthInfo }) {
  const [currentEmail, setCurrentEmail] = useState(auth.email);
  return (
    <>
      <EmailSection auth={auth} currentEmail={currentEmail} onChanged={setCurrentEmail} />
      <PasswordSection auth={auth} currentEmail={currentEmail} />
    </>
  );
}

function EmailSection({ auth, currentEmail, onChanged }: { auth: AccountAuthInfo; currentEmail: string; onChanged: (email: string) => void }) {
  const t = useTranslations("Account");
  const tAuth = useTranslations("Auth");
  const locale = useLocale();
  const router = useRouter();
  const accountPath = locale === "en" ? "/en/pembeli/akun" : "/pembeli/akun";

  const [stage, setStage] = useState<"idle" | "enter" | "verify">("idle");
  const [newEmail, setNewEmail] = useState(auth.pendingEmail ?? "");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  // Remounts the code step after the first of two codes (secure email change) is accepted.
  const [codeRound, setCodeRound] = useState(0);
  const [justSent, setJustSent] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const address = newEmail.trim().toLowerCase();
    if (!isValidMarketingEmail(address)) {
      setError(t("email_invalid"));
      return;
    }
    if (address === currentEmail.trim().toLowerCase()) {
      setError(t("email_same"));
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const res = await supabase.auth.updateUser(
        { email: address },
        { emailRedirectTo: buildMarketingOAuthCallbackUrl(window.location.origin, accountPath) }
      );
      if (res.error) {
        setError(tAuth(`otp_err_${resolveAuthEmailErrorKey(res.error)}`));
        return;
      }
      setNewEmail(address);
      setJustSent(true);
      setCodeRound(0);
      setStage("verify");
    } catch {
      setError(tAuth("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (code: string) => {
    const supabase = createClient();
    let res = await supabase.auth.verifyOtp({ email: newEmail, token: code, type: "email_change" });
    if (res.error) {
      // With "Secure email change" the old address gets its own code; accept it in any order.
      const viaCurrent = await supabase.auth.verifyOtp({ email: currentEmail, token: code, type: "email_change" });
      if (viaCurrent.error) return resolveAuthEmailErrorKey(res.error);
      res = viaCurrent;
    }
    const finalEmail = res.data?.session?.user?.email ?? res.data?.user?.email ?? "";
    if (res.data?.session?.access_token && finalEmail.toLowerCase() === newEmail.toLowerCase()) {
      try {
        await handleSyncEmail();
      } catch {
        // Auth already holds the new email; the profile copy is refreshed on the next sync.
      }
      onChanged(newEmail);
      setStage("idle");
      setInfo(t("email_changed", { email: newEmail }));
      setNewEmail("");
      router.refresh();
      return null;
    }
    setInfo(t("email_one_more"));
    setCodeRound((r: number) => r + 1);
    return null;
  };

  const handleResend = async () => {
    const supabase = createClient();
    const res = await supabase.auth.resend({ type: "email_change", email: newEmail });
    return res.error ? resolveAuthEmailErrorKey(res.error) : null;
  };

  return (
    <section aria-labelledby="account-email" className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-6 sm:p-8 space-y-5">
      <div>
        <h2 id="account-email" className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] flex items-center gap-2">
          <Mail className="w-4 h-4 text-[var(--color-signal-deep)]" aria-hidden /> {t("email_title")}
        </h2>
        <p className="text-sm text-[var(--color-ink)] mt-2">
          {t("email_current")}: <span className="font-bold break-all">{currentEmail}</span>
        </p>
        {auth.hasGoogleLogin && <p className="text-xs text-[var(--color-muted)] mt-1">{t("email_google_note")}</p>}
      </div>

      <Notice kind="error" text={error} />
      <Notice kind="success" text={info} />

      {stage === "idle" && (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" className={primaryButton} onClick={() => { setStage("enter"); setError(""); setInfo(""); setNewEmail(""); }}>
            {t("email_change")}
          </button>
          {auth.pendingEmail && newEmail && (
            <button type="button" className={linkButton} onClick={() => { setStage("verify"); setError(""); setInfo(""); }}>
              {t("email_pending", { email: newEmail })}
            </button>
          )}
        </div>
      )}

      {stage === "enter" && (
        <form onSubmit={handleRequest} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="account-new-email" className={labelClass}>{t("email_new")}</label>
            <input
              id="account-new-email"
              type="email"
              autoComplete="email"
              maxLength={254}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder={tAuth("email_ph")}
              className={inputClass}
              required
            />
            <p className="text-[11px] text-[var(--color-muted)]">{t("email_code_hint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              {busy ? t("saving") : t("email_send_code")}
            </button>
            <button type="button" disabled={busy} className={linkButton} onClick={() => { setStage("idle"); setError(""); }}>
              {t("cancel")}
            </button>
          </div>
        </form>
      )}

      {stage === "verify" && newEmail && (
        <EmailOtpStep
          key={`${newEmail}-${codeRound}`}
          email={newEmail}
          notice={t("email_verify_notice")}
          onVerify={handleVerify}
          onResend={handleResend}
          onBack={() => { setStage("idle"); setError(""); setInfo(""); }}
          backLabel={t("cancel")}
          submitLabel={t("email_confirm")}
          initialCooldown={justSent && codeRound === 0 ? undefined : 0}
        />
      )}
    </section>
  );
}

function PasswordSection({ auth, currentEmail }: { auth: AccountAuthInfo; currentEmail: string }) {
  const t = useTranslations("Account");
  const tAuth = useTranslations("Auth");
  const locale = useLocale();
  const accountPath = locale === "en" ? "/en/pembeli/akun" : "/pembeli/akun";

  const [mode, setMode] = useState<"current" | "code">(auth.hasPasswordLogin ? "current" : "code");
  const [codeSent, setCodeSent] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c: number) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setCode("");
  };

  const newPasswordProblem = (): string => {
    if (!isValidNewPassword(next)) return t("pw_min");
    if (next !== confirm) return t("pw_mismatch");
    return "";
  };

  const finish = async (userId: string) => {
    const failure = await updateSessionPassword(createClient(), next, userId);
    if (failure) {
      setError(tAuth(`otp_err_${failure}`));
      return;
    }
    reset();
    setCodeSent(false);
    setInfo(t("pw_changed"));
  };

  const handleCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const problem = newPasswordProblem();
    if (problem) {
      setError(problem);
      return;
    }
    if (!current) {
      setError(t("pw_wrong_current"));
      return;
    }
    setBusy(true);
    try {
      // Confirms the current password; on success Supabase also refreshes this session.
      const res = await createClient().auth.signInWithPassword({ email: currentEmail, password: current });
      if (!isSignInReceiptValid(res) || res.data.user.id !== auth.userId) {
        setError(t("pw_wrong_current"));
        return;
      }
      await finish(auth.userId);
    } catch {
      setError(tAuth("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  const handleSendCode = async () => {
    if (cooldown > 0 || busy) return;
    setError("");
    setInfo("");
    setBusy(true);
    try {
      const res = await requestRecoveryCodeAction(currentEmail, accountPath, locale === "en" ? "en" : "id");
      if (res.status === "request_accepted" || res.status === "rate_limited") {
        setCodeSent(true);
        setCooldown(OTP_RESEND_COOLDOWN_SECONDS);
        if (res.status === "rate_limited") setError(tAuth("otp_err_otp_rate_limit"));
        else setInfo(t("pw_code_sent", { email: currentEmail }));
      } else {
        setError(tAuth("fp_err_unavailable"));
      }
    } catch {
      setError(tAuth("fp_err_unavailable"));
    } finally {
      setBusy(false);
    }
  };

  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    const token = normalizeOtpCode(code);
    if (!isOtpCodeFormat(token)) {
      setError(tAuth("otp_format"));
      return;
    }
    const problem = newPasswordProblem();
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    try {
      const result = await verifyRecoveryOtp(createClient(), currentEmail, token);
      if (!result.ok) {
        setError(tAuth(`otp_err_${result.error}`));
        return;
      }
      if (result.userId !== auth.userId) {
        setError(tAuth("otp_err_generic"));
        return;
      }
      await finish(result.userId);
    } catch {
      setError(tAuth("otp_err_generic"));
    } finally {
      setBusy(false);
    }
  };

  const newPasswordFields = (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="space-y-1.5">
        <label htmlFor="account-pw-new" className={labelClass}>{t("pw_new")}</label>
        <input id="account-pw-new" type="password" autoComplete="new-password" minLength={MARKETING_MIN_PASSWORD} maxLength={128} value={next} onChange={(e) => setNext(e.target.value)} placeholder={tAuth("password_ph")} className={inputClass} required />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="account-pw-confirm" className={labelClass}>{t("pw_confirm")}</label>
        <input id="account-pw-confirm" type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} required />
      </div>
    </div>
  );

  return (
    <section aria-labelledby="account-password" className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-6 sm:p-8 space-y-5">
      <div>
        <h2 id="account-password" className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--color-signal-deep)]" aria-hidden /> {t("password_title")}
        </h2>
        <p className="text-xs text-[var(--color-muted)] mt-2 leading-relaxed">
          {mode === "current" ? t("pw_desc_current") : auth.hasPasswordLogin ? t("pw_desc_code") : t("pw_google_note")}
        </p>
      </div>

      <Notice kind="error" text={error} />
      <Notice kind="success" text={info} />

      {mode === "current" ? (
        <form onSubmit={handleCurrent} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="account-pw-current" className={labelClass}>{t("pw_current")}</label>
            <input id="account-pw-current" type="password" autoComplete="current-password" maxLength={128} value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} required />
          </div>
          {newPasswordFields}
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              {busy ? t("saving") : t("pw_submit")}
            </button>
            <button type="button" disabled={busy} className={linkButton} onClick={() => { setMode("code"); setError(""); setInfo(""); reset(); }}>
              {t("pw_use_code")}
            </button>
          </div>
        </form>
      ) : !codeSent ? (
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" disabled={busy || cooldown > 0} className={primaryButton} onClick={handleSendCode}>
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
            {t("pw_send_code")}
          </button>
          {auth.hasPasswordLogin && (
            <button type="button" disabled={busy} className={linkButton} onClick={() => { setMode("current"); setError(""); setInfo(""); }}>
              {t("pw_use_current")}
            </button>
          )}
        </div>
      ) : (
        <form onSubmit={handleCode} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="account-pw-code" className={labelClass}>{tAuth("otp_label")}</label>
            <input
              id="account-pw-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={12}
              value={code}
              onChange={(e) => setCode(normalizeOtpCode(e.target.value))}
              placeholder="123456"
              className={`${inputClass} tracking-[0.3em] text-center text-lg`}
              required
            />
          </div>
          {newPasswordFields}
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}
              {busy ? t("saving") : t("pw_submit")}
            </button>
            <button type="button" disabled={busy || cooldown > 0} className={linkButton} onClick={handleSendCode}>
              {cooldown > 0 ? tAuth("otp_resend_in", { seconds: cooldown }) : tAuth("otp_resend")}
            </button>
            {auth.hasPasswordLogin && (
              <button type="button" disabled={busy} className={linkButton} onClick={() => { setMode("current"); setCodeSent(false); setError(""); setInfo(""); reset(); }}>
                {t("pw_use_current")}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

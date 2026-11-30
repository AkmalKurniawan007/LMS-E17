"use client";

import Link from "next/link";
import { AlertCircle, CheckCircle } from "lucide-react";
import MarketingAuthShell from "@/components/marketing/auth/MarketingAuthShell";
import { authInputClass, authLabelClass, authButtonClass } from "@/components/marketing/auth/styles";
import { Suspense, useActionState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { buildMarketingAuthLink } from "@/lib/marketing-return-path";
import {
  buildMarketingAuthTarget,
  isValidMarketingEmail,
  parseMarketingQueryParams,
} from "@/lib/marketing-auth-flow";
import type { RecoveryStatus } from "@/lib/password-recovery";
import { requestRecoveryCodeAction } from "./actions";

/**
 * Web Marketing password recovery by email LINK (spec v0.5 §4.7).
 * Only requests the shared recovery email; the password is changed on /pembeli/atur-ulang-password
 * by an explicit POST carrying the one-time link proof.
 */
type RequestState = { status: RecoveryStatus; email: string };

const errorKeys: Partial<Record<RecoveryStatus, string>> = {
  validation_error: "email_invalid",
  rate_limited: "otp_err_otp_rate_limit",
};

function MarketingForgotPasswordForm() {
  const searchParams = useSearchParams();
  const rawLocale = useLocale();
  const activeLocale = (rawLocale === "en" ? "en" : "id") as "id" | "en";
  const t = useTranslations("Auth");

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

  const request = async (_prev: RequestState, data: FormData): Promise<RequestState> => {
    const raw = data.get("email");
    const email = typeof raw === "string" ? raw.trim() : "";
    if (!isValidMarketingEmail(email)) return { status: "validation_error", email };
    try {
      const res = await requestRecoveryCodeAction(email, target, activeLocale);
      return { status: res.status, email };
    } catch {
      return { status: "request_unavailable", email };
    }
  };
  const [state, formAction, busy] = useActionState<RequestState, FormData>(request, { status: "idle", email: "" });

  const accepted = state.status === "request_accepted";
  const error = accepted || state.status === "idle" ? "" : t(errorKeys[state.status] ?? "fp_err_link_unavailable");

  return (
    <MarketingAuthShell variant="recovery" title={t("fp_title")} subtitle={t("fp_sub")} backHref={loginHref}>

        {error && (
          <div role="alert" className="mb-5 p-4 text-[14px] text-red-700 bg-red-50 border-l-4 border-red-500 font-bold rounded-r-lg flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>{error}</span>
          </div>
        )}
        {accepted && (
          <div role="status" className="mb-5 p-4 text-[14px] text-emerald-800 bg-emerald-50 border-l-4 border-emerald-500 font-bold rounded-r-lg flex items-start gap-2">
            <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
            <span>{t("fp_link_accepted")}</span>
          </div>
        )}

        <form className="space-y-5" action={formAction} noValidate>
          <div className="space-y-2.5">
            <label htmlFor="fp-email" className={authLabelClass}>{t("email")}</label>
            <input
              id="fp-email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              defaultValue={state.email}
              placeholder={t("email_ph")}
              className={authInputClass}
              required
            />
          </div>
          <button type="submit" disabled={busy} className={authButtonClass}>
            {busy ? t("processing") : accepted ? t("fp_link_resend") : t("fp_send")}
          </button>
        </form>

        <p className="text-center text-[15px] text-[var(--color-muted)] pt-8 font-medium">
          {t("fp_remember")}{" "}
          <Link
            href={loginHref}
            className="font-bold text-[var(--color-ink)] hover:bg-[var(--color-signal)] px-2 py-1 rounded transition-colors underline decoration-2 decoration-[var(--color-signal)]/50 underline-offset-4"
          >
            {t("login_here")}
          </Link>
        </p>
    </MarketingAuthShell>
  );
}

export default function MarketingForgotPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[var(--color-paper)] p-4"><div className="animate-spin h-8 w-8 border-4 border-[var(--color-signal)] border-t-transparent rounded-full"></div></div>}>
      <MarketingForgotPasswordForm />
    </Suspense>
  );
}

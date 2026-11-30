"use client";

import React, { useState, useTransition } from "react";
import { Link } from "@/i18n/routing";
import { useTranslations, useLocale } from "next-intl";
import { User, Mail, Phone, MapPin, Building2, Shield, CheckCircle2, AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import type { BuyerProfileDTO, BuyerProfileUpdateReceipt } from "@/lib/marketing-account";
import { handleUpdateProfile } from "./actions";

interface AccountFormClientProps {
  initialProfile: BuyerProfileDTO;
  /** Login email from Supabase Auth (public.users.email can lag behind after a change). */
  authEmail?: string;
  /** Rendered above the biodata form (purchased packages). */
  packages?: React.ReactNode;
  /** Rendered below the biodata form (email and password settings). */
  security?: React.ReactNode;
}

export default function AccountFormClient({ initialProfile, authEmail, packages, security }: AccountFormClientProps) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const [fullName, setFullName] = useState(initialProfile.full_name || "");
  const [phone, setPhone] = useState(initialProfile.phone || "");
  const [domicile, setDomicile] = useState(initialProfile.domicile || "");
  const [institution, setInstitution] = useState(initialProfile.institution || "");

  const [receipt, setReceipt] = useState<BuyerProfileUpdateReceipt | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setReceipt(null);

    startTransition(async () => {
      const res = await handleUpdateProfile({
        full_name: fullName,
        phone: phone || null,
        domicile: domicile || null,
        institution: institution || null,
      });

      if (!res.success) {
        setErrorMessage(res.error || t("update_failed"));
      } else if (res.receipt) {
        setReceipt(res.receipt);
        setFullName(res.receipt.full_name);
        setPhone(res.receipt.phone || "");
        setDomicile(res.receipt.domicile || "");
        setInstitution(res.receipt.institution || "");
      }
    });
  };

  const getRoleBadge = (role: string | null) => {
    if (!role) {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
          <Shield className="w-3.5 h-3.5 text-amber-600" /> {t("role_buyer")}
        </span>
      );
    }
    if (role === "admin") {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-800 border border-purple-200">
          <Shield className="w-3.5 h-3.5 text-purple-600" /> Administrator
        </span>
      );
    }
    if (role === "mentor") {
      return (
        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-800 border border-blue-200">
          <Shield className="w-3.5 h-3.5 text-blue-600" /> Mentor
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
        <Shield className="w-3.5 h-3.5 text-emerald-600" /> {t("role_student")}
      </span>
    );
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <Link
            href="/pembeli/kelas-saya"
            className="inline-flex items-center gap-2 text-sm font-bold text-[var(--color-muted)] hover:text-[var(--color-ink)] transition-colors mb-2"
          >
            <ArrowLeft className="w-4 h-4" /> {t("back")}
          </Link>
          <h1 className="font-display italic text-3xl sm:text-4xl font-black text-[var(--color-ink)] uppercase tracking-tight">
            {t("title")}
          </h1>
          <p className="text-sm text-[var(--color-muted)] mt-1">
            {t("subtitle")}
          </p>
        </div>
        <div className="hidden sm:block">
          {getRoleBadge(initialProfile.role)}
        </div>
      </div>

      {receipt && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3 animate-in fade-in">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">{t("updated")}</p>
            <p className="text-xs text-emerald-800 mt-0.5">
              {t("saved_at", { time: new Date(receipt.timestamp).toLocaleString(locale === "en" ? "en-US" : "id-ID"), email: receipt.email })}
            </p>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="mb-6 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3 animate-in fade-in">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">{t("error")}</p>
            <p className="text-xs text-rose-800 mt-0.5">{errorMessage}</p>
          </div>
        </div>
      )}

      <div className="space-y-6">
      {packages}

      <div className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-6 sm:p-8 space-y-8">
        {/* Identitas Akun (Read-only) */}
        <div>
          <h2 className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] mb-4 flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--color-signal)]" /> {t("identity")}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-[var(--color-muted)] uppercase mb-1">
                {t("email_label")}
              </label>
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-sm font-semibold select-none">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate">{authEmail || initialProfile.email}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {t("email_note")}
              </p>
            </div>
            <div>
              <label className="block text-xs font-bold text-[var(--color-muted)] uppercase mb-1">
                {t("role_label")}
              </label>
              <div className="pt-1 sm:hidden">
                {getRoleBadge(initialProfile.role)}
              </div>
              <div className="hidden sm:block pt-1">
                {getRoleBadge(initialProfile.role)}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {t("role_note")}
              </p>
            </div>
          </div>
        </div>

        <hr className="border-[var(--color-cream-line)]" />

        {/* Form Biodata Pembeli */}
        <form onSubmit={handleSubmit} className="space-y-6">
          <h2 className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] flex items-center gap-2">
            <User className="w-4 h-4 text-[var(--color-signal)]" /> {t("bio")}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="account-full-name" className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                {t("full_name")} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  id="account-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t("full_name")}
                  required
                  maxLength={100}
                  className="w-full h-12 px-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-bold text-[var(--color-ink)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="account-phone" className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                {t("phone")}
              </label>
              <div className="relative flex items-center">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  id="account-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="08123456789"
                  maxLength={25}
                  className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-medium text-[var(--color-ink)]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="account-domicile" className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                {t("domicile")}
              </label>
              <div className="relative flex items-center">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  id="account-domicile"
                  type="text"
                  value={domicile}
                  onChange={(e) => setDomicile(e.target.value)}
                  placeholder={t("domicile_ph")}
                  maxLength={100}
                  className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-medium text-[var(--color-ink)]"
                />
              </div>
            </div>

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="account-institution" className="block text-xs font-black uppercase tracking-wider text-[var(--color-ink)]">
                {t("institution")}
              </label>
              <div className="relative flex items-center">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  id="account-institution"
                  type="text"
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  placeholder={t("institution_ph")}
                  maxLength={100}
                  className="w-full h-12 pl-10 pr-4 rounded-xl border border-[var(--color-cream-line)] bg-[var(--color-paper)] focus:bg-white focus:outline-none focus:border-[var(--color-ink)] focus:ring-2 focus:ring-[var(--color-ink)]/10 text-sm font-medium text-[var(--color-ink)]"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] text-white text-sm font-black transition-all disabled:opacity-50"
            >
              {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              {isPending ? t("saving") : t("save")}
            </button>
          </div>
        </form>

      </div>

      {security}
      </div>
    </div>
  );
}

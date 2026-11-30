"use client";

import React, { useState, useTransition } from "react";
import { CheckCircle2, MessageCircle, Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { whatsappNumber } from "../data/marketing-data";
import { validateLeadInput, type LeadErrorCode, type LeadField } from "@/lib/lead-validation";
import { submitConsultationLead, type ConsultationLeadResult } from "@/app/[locale]/(marketing)/lead-actions";

type ProgramOption = { slug: string; name: string };

const inputClass =
  "w-full rounded-xl border border-[var(--color-cream-line)] bg-white px-4 py-3 text-[15px] text-[var(--color-ink)] placeholder:text-[var(--color-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--color-signal)] focus:border-[var(--color-signal)] aria-[invalid=true]:border-red-500";

export default function ConsultationSection({ dbPrograms = [] }: { dbPrograms?: any[] }) {
  const t = useTranslations("Lead");
  const programs: ProgramOption[] = dbPrograms
    .filter((p) => typeof p?.slug === "string" && typeof p?.name === "string")
    .map((p) => ({ slug: p.slug, name: p.name }));

  const [form, setForm] = useState({ fullName: "", email: "", phone: "", programInterest: "", website: "" });
  const [errors, setErrors] = useState<Partial<Record<LeadField, LeadErrorCode>>>({});
  const [formError, setFormError] = useState<"err_rate" | "err_server" | null>(null);
  const [sentName, setSentName] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const update = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    if (field in errors) setErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    const local = validateLeadInput(form);
    if (!local.ok) {
      setErrors(local.errors);
      return;
    }
    startTransition(async () => {
      const res = await submitConsultationLead(form).catch((): ConsultationLeadResult => ({ ok: false, error: "err_server" }));
      if (res.ok) {
        setSentName(local.data.fullName);
        return;
      }
      setErrors(res.errors ?? {});
      setFormError(res.error ?? null);
    });
  };

  const programName = programs.find((p) => p.slug === form.programInterest)?.name;
  const waText = programName
    ? t("wa_message_program", { name: sentName ?? "", program: programName })
    : t("wa_message", { name: sentName ?? "" });
  const waUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(waText)}`;

  const fieldError = (field: LeadField) =>
    errors[field] ? (
      <p id={`lead-${field}-error`} className="mt-1.5 text-[13px] text-red-600">
        {t(errors[field]!)}
      </p>
    ) : null;

  return (
    <section id="konsultasi" className="relative w-full bg-[var(--color-paper)] py-20 lg:py-28">
      <div className="max-w-[1100px] mx-auto px-6 lg:px-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">
        <div className="lg:col-span-5">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--color-signal-deep)] mb-4">{t("eyebrow")}</p>
          <h2 className="font-display italic uppercase font-extrabold text-[34px] md:text-[44px] leading-[1.05] tracking-tight text-[var(--color-ink)] mb-5">
            {t("title")}
          </h2>
          <p className="text-[17px] text-[var(--color-muted)] leading-relaxed">{t("subtitle")}</p>
        </div>

        <div className="lg:col-span-7 bg-white border border-[var(--color-cream-line)] rounded-3xl p-6 md:p-8 shadow-sm">
          {sentName ? (
            <div className="flex flex-col items-start gap-4" role="status">
              <CheckCircle2 className="w-10 h-10 text-emerald-600" />
              <h3 className="text-[22px] font-bold text-[var(--color-ink)]">{t("success_title", { name: sentName })}</h3>
              <p className="text-[16px] text-[var(--color-muted)] leading-relaxed">{t("success_desc")}</p>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#25D366] hover:bg-[#1fb757] text-white font-bold px-6 py-3 transition-colors focus:outline-none focus:ring-2 focus:ring-[#25D366] focus:ring-offset-2"
              >
                <MessageCircle className="w-5 h-5" />
                {t("wa_continue")}
              </a>
            </div>
          ) : (
            <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="md:col-span-2">
                <label htmlFor="lead-fullName" className="block text-sm font-semibold text-[var(--color-ink)] mb-1.5">{t("name")}</label>
                <input id="lead-fullName" name="fullName" autoComplete="name" maxLength={100} value={form.fullName} onChange={update("fullName")}
                  placeholder={t("name_ph")} className={inputClass} aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? "lead-fullName-error" : undefined} />
                {fieldError("fullName")}
              </div>
              <div>
                <label htmlFor="lead-email" className="block text-sm font-semibold text-[var(--color-ink)] mb-1.5">{t("email")}</label>
                <input id="lead-email" name="email" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={update("email")}
                  placeholder={t("email_ph")} className={inputClass} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "lead-email-error" : undefined} />
                {fieldError("email")}
              </div>
              <div>
                <label htmlFor="lead-phone" className="block text-sm font-semibold text-[var(--color-ink)] mb-1.5">{t("phone")}</label>
                <input id="lead-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={32} value={form.phone} onChange={update("phone")}
                  placeholder={t("phone_ph")} className={inputClass} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? "lead-phone-error" : undefined} />
                {fieldError("phone")}
              </div>
              <div className="md:col-span-2">
                <label htmlFor="lead-program" className="block text-sm font-semibold text-[var(--color-ink)] mb-1.5">{t("program")}</label>
                <select id="lead-program" name="programInterest" value={form.programInterest} onChange={update("programInterest")}
                  className={inputClass} aria-invalid={Boolean(errors.programInterest)} aria-describedby={errors.programInterest ? "lead-programInterest-error" : undefined}>
                  <option value="">{t("program_none")}</option>
                  {programs.map((p) => (
                    <option key={p.slug} value={p.slug}>{p.name}</option>
                  ))}
                </select>
                {fieldError("programInterest")}
              </div>

              {/* Honeypot anti-bot: tersembunyi dari pengguna dan pembaca layar. */}
              <div aria-hidden="true" className="absolute -left-[10000px] w-px h-px overflow-hidden">
                <label htmlFor="lead-website">Website</label>
                <input id="lead-website" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={update("website")} />
              </div>

              <div className="md:col-span-2 flex flex-col gap-3">
                {formError && <p className="text-[14px] text-red-600" role="alert">{t(formError)}</p>}
                <button type="submit" disabled={isPending}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--color-ink)] hover:bg-[var(--color-ink-2)] disabled:opacity-60 text-white font-bold px-8 py-3.5 transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--color-ink)] focus:ring-offset-2">
                  <Send className="w-4 h-4" />
                  {isPending ? t("sending") : t("submit")}
                </button>
                <p className="text-[13px] text-[var(--color-muted)]">{t("privacy_note")}</p>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

"use client";

import React from "react";
import { Link } from "@/i18n/routing";
import { useLocale, useTranslations } from "next-intl";
import { Package, ArrowRight, CalendarClock, Users } from "lucide-react";
import type { AccountPackageItem, AccountPackageStatus } from "@/lib/account-packages";

const STATUS_STYLE: Record<AccountPackageStatus, string> = {
  active: "bg-emerald-50 text-emerald-800 border-emerald-200",
  processing: "bg-sky-50 text-sky-800 border-sky-200",
  pending: "bg-amber-50 text-amber-900 border-amber-200",
  review: "bg-amber-50 text-amber-900 border-amber-200",
  rejected: "bg-rose-50 text-rose-800 border-rose-200",
  cancelled: "bg-slate-100 text-slate-700 border-slate-200",
  closed: "bg-slate-100 text-slate-700 border-slate-200",
  unknown: "bg-slate-100 text-slate-700 border-slate-200",
};
const KNOWN_TIERS = new Set(["junior", "expert", "complete", "bootcamp", "modular"]);

export default function AccountPackagesCard({ items, loadFailed }: { items: AccountPackageItem[]; loadFailed: boolean }) {
  const t = useTranslations("Account");
  const locale = useLocale();
  const dateLocale = locale === "en" ? "en-US" : "id-ID";
  const formatDate = (iso: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(dateLocale, { day: "numeric", month: "long", year: "numeric" });
  };

  return (
    <section aria-labelledby="account-packages" className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-6 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h2 id="account-packages" className="text-sm font-black uppercase tracking-wider text-[var(--color-ink)] flex items-center gap-2">
          <Package className="w-4 h-4 text-[var(--color-signal-deep)]" aria-hidden /> {t("packages_title")}
        </h2>
        <Link href="/pembeli/kelas-saya" className="inline-flex items-center gap-1 text-xs font-bold text-[var(--color-ink)] hover:underline">
          {t("packages_detail")} <ArrowRight className="w-3.5 h-3.5" aria-hidden />
        </Link>
      </div>

      {loadFailed ? (
        <p role="alert" className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-4">{t("packages_load_failed")}</p>
      ) : items.length === 0 ? (
        <div className="text-sm text-[var(--color-muted)] bg-[var(--color-paper)] border border-[var(--color-cream-line)] rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
          <span>{t("packages_empty")}</span>
          <Link href="/programs" className="inline-flex items-center gap-1 font-bold text-[var(--color-ink)] hover:underline">
            {t("packages_browse")} <ArrowRight className="w-3.5 h-3.5" aria-hidden />
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const tierName = KNOWN_TIERS.has(item.tierType) ? t(`tier_${item.tierType}`) : item.tierLabel || item.tierType;
            const ordered = formatDate(item.orderedAt);
            const expires = formatDate(item.expiresAt);
            return (
              <li key={item.id} className="rounded-xl border border-[var(--color-cream-line)] p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-bold text-[var(--color-ink)] leading-snug">{item.programName || t("packages_unnamed")}</p>
                    <p className="text-xs font-semibold text-[var(--color-muted)] mt-0.5">
                      {t("packages_tier", { tier: tierName })}
                      {ordered ? ` · ${t("packages_ordered", { date: ordered })}` : ""}
                    </p>
                  </div>
                  <span className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-black uppercase tracking-wide border ${STATUS_STYLE[item.status]}`}>
                    {t(`pkg_status_${item.status}`)}
                  </span>
                </div>
                {(expires || item.className || item.awaitingClass) && (
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[var(--color-ink)]">
                    {expires && (
                      <span className="inline-flex items-center gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5 text-[var(--color-muted)]" aria-hidden /> {t("packages_expires", { date: expires })}
                      </span>
                    )}
                    {item.className && (
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[var(--color-muted)]" aria-hidden /> {t("packages_class", { name: item.className })}
                      </span>
                    )}
                    {item.awaitingClass && (
                      <span className="inline-flex items-center gap-1.5 text-amber-900">
                        <Users className="w-3.5 h-3.5" aria-hidden /> {t("packages_awaiting_class")}
                      </span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

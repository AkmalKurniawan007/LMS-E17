import React from "react";
import MarketingHeader from "@/components/marketing/MarketingHeader";
import FooterSection from "@/components/marketing/sections/FooterSection";
import { whatsappNumber } from "@/components/marketing/data/marketing-data";
import { getMarketingSession } from "@/utils/marketing-auth";
import { getTranslations } from "next-intl/server";
import { localizedAlternates } from "@/lib/seo";

const CONTACT_EMAIL = "hello@e17course.com";
const WHATSAPP_DISPLAY = "0813-9927-1717";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Privacy" });
  return {
    title: t("meta_title"),
    description: t("meta_desc"),
    alternates: localizedAlternates("/kebijakan-privasi", locale),
  };
}

// Bagian kebijakan: "items" dipisah per baris jadi daftar, "body" satu paragraf.
const SECTIONS = [
  { key: "collect", kind: "items" },
  { key: "use", kind: "items" },
  { key: "cookie", kind: "body" },
  { key: "portfolio", kind: "body" },
  { key: "vendors", kind: "items" },
  { key: "security", kind: "body" },
  { key: "rights", kind: "body" },
] as const;

export default async function KebijakanPrivasiPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Privacy" });
  const { isLoggedIn, purchasedProgramId, role, hasLmsAccess } = await getMarketingSession();

  return (
    <div className="min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)] font-sans">
      <MarketingHeader isLoggedIn={isLoggedIn} purchasedProgramId={purchasedProgramId} userRole={role} hasLmsAccess={hasLmsAccess} />

      <section className="w-full bg-[var(--color-ink)] text-white pt-32 pb-16 lg:pt-40 lg:pb-20">
        <div className="max-w-[760px] mx-auto px-6">
          <p className="font-mono text-xs tracking-[0.2em] uppercase text-[var(--color-bronze)] mb-5">{t("eyebrow")}</p>
          <h1 className="font-display italic text-[40px] md:text-[56px] font-black uppercase tracking-tight leading-[1] mb-6">{t("title")}</h1>
          <p className="text-[13px] font-mono text-[var(--color-muted-light)]">{t("updated")}</p>
        </div>
      </section>

      <article className="max-w-[760px] mx-auto px-6 py-14 lg:py-20 text-[16px] leading-relaxed">
        <p className="mb-12 text-[17px] font-medium">{t("intro")}</p>

        {SECTIONS.map(({ key, kind }) => (
          <section key={key} className="mb-10">
            <h2 className="text-[22px] font-black tracking-tight mb-4">{t(`${key}_title`)}</h2>
            {kind === "items" ? (
              <ul className="list-disc pl-5 space-y-3 marker:text-[var(--color-signal)]">
                {t(`${key}_items`).split("\n").map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : (
              <p>{t(`${key}_body`)}</p>
            )}
          </section>
        ))}

        <section className="mb-10">
          <h2 className="text-[22px] font-black tracking-tight mb-4">{t("contact_title")}</h2>
          <p className="mb-4">{t("contact_body")}</p>
          <ul className="space-y-2 font-medium">
            <li>
              {t("contact_email")}:{" "}
              <a href={`mailto:${CONTACT_EMAIL}`} className="text-[var(--color-signal-deep)] underline underline-offset-4">{CONTACT_EMAIL}</a>
            </li>
            <li>
              {t("contact_wa")}:{" "}
              <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noopener noreferrer" className="text-[var(--color-signal-deep)] underline underline-offset-4">{WHATSAPP_DISPLAY}</a>
            </li>
          </ul>
        </section>

        <p className="text-[14px] text-[var(--color-muted)] border-t border-black/10 pt-6">{t("changes_body")}</p>
      </article>

      <FooterSection />
    </div>
  );
}

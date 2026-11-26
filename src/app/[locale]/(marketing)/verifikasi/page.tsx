import MarketingHeader from "@/components/marketing/MarketingHeader";
import FooterSection from "@/components/marketing/sections/FooterSection";
import { getMarketingSession } from "@/utils/marketing-auth";
import { getTranslations } from "next-intl/server";
import { localizedAlternates } from "@/lib/seo";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Verifikasi" });
  return { title: t("title"), description: t("desc"), alternates: localizedAlternates("/verifikasi", locale) };
}

export default async function VerifikasiPage({ params }: Props) {
  const { locale } = await params;
  const { isLoggedIn, purchasedProgramId, role, hasLmsAccess } = await getMarketingSession();

  return (
    <div className="min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)]">
      <MarketingHeader isLoggedIn={isLoggedIn} purchasedProgramId={purchasedProgramId} userRole={role} hasLmsAccess={hasLmsAccess} />
      <main className="bg-[var(--color-ink)] px-6 pb-24 pt-40 text-center text-white">
        <h1 className="text-4xl font-bold">{locale === "en" ? "Certificate verification" : "Verifikasi sertifikat"}</h1>
        <p className="mt-4 text-xl">Coming soon</p>
      </main>
      <FooterSection />
    </div>
  );
}

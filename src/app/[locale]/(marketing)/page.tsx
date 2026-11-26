import MarketingView from "@/components/marketing/MarketingView"
import { getActiveMarketingPrograms } from "@/app/(lms)/(dashboard)/admin/marketing/program-actions"
import { getMarketingSession } from "@/utils/marketing-auth"
import { getTranslations } from "next-intl/server"
import { getSiteUrl, localizedAlternates, ogLocale } from "@/lib/seo"

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params
  const t = await getTranslations({ locale, namespace: "Meta" })
  return {
    title: t("home_title"),
    description: t("home_desc"),
    alternates: localizedAlternates("/", locale),
    openGraph: {
      type: "website",
      siteName: "E17 Course",
      title: t("home_title"),
      description: t("home_desc"),
      locale: ogLocale(locale),
      images: [{ url: "/assets/logo-wide.png", alt: "E17 Course" }],
    },
    twitter: { card: "summary_large_image", title: t("home_title"), description: t("home_desc") },
  }
}

export const revalidate = 0;

export default async function Home() {
  const dbPrograms = await getActiveMarketingPrograms();

  // Transform DB programs to shape expected by marketing components
  const programs = dbPrograms.map(p => ({
    id: p.slug,                  // komponen pakai slug sebagai id (ui-ux, fullstack-web, dll)
    slug: p.slug,
    marketingProgramId: p.id,
    is_flagship: p.is_flagship ?? false,
    lmsProgramId: p.lms_program_id,
    name: p.name,
    shortName: p.short_name,
    description: p.description ?? "",
    sessions: p.sessions_count,
    modules: p.modules_count,
    price: p.tiers?.find(t => t.tier_type === "complete")?.price ?? 0,
    originalPrice: p.tiers?.find(t => t.tier_type === "complete")?.original_price ?? 0,
    rating: p.rating,
    students: p.students_count,
    videoUrl: "",
    thumbnailText: p.thumbnail_text ?? p.short_name,
    features: p.tiers?.find(t => t.tier_type === "complete")?.features ?? [],
    tiers: p.tiers?.map(t => ({
      type: t.tier_type,
      label: t.label,
      price: t.price,
      originalPrice: t.original_price,
      popular: t.is_popular,
      features: t.features,
      excludes: t.excludes,
    })) ?? [],
    curriculum: p.curriculum?.map(c => ({
      id: c.id,
      title: c.title,
      description: c.description ?? "",
      duration: c.duration ?? "",
      preview_video_url: c.preview_video_url,
      access_tiers: c.access_tiers,
    })) ?? [],
  }))

  const { isLoggedIn, purchasedProgramId, purchasedTier, purchasedProgramIds, role, hasLmsAccess } = await getMarketingSession()

  const siteUrl = getSiteUrl()
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", name: "E17 Course", url: siteUrl, logo: `${siteUrl}/assets/logo-square.png` },
      ...programs.map(p => ({
        "@type": "Course",
        name: p.name,
        description: p.description || p.name,
        url: `${siteUrl}/program/${p.slug}`,
        provider: { "@type": "Organization", name: "E17 Course", url: siteUrl },
      })),
    ],
  }

  return (
    <>
    <script
      type="application/ld+json"
      // Data dari katalog publik; "<" di-escape agar tidak bisa menutup tag script.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
    />
    <MarketingView 
      dbPrograms={programs} 
      isLoggedIn={isLoggedIn}
      purchasedProgramId={purchasedProgramId}
      purchasedTier={purchasedTier}
      purchasedProgramIds={purchasedProgramIds}
      userRole={role}
      hasLmsAccess={hasLmsAccess}
    />
    </>
  )
}

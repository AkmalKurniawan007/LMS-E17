import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, Globe } from 'lucide-react'
import { createClient } from '@/utils/supabase/server'
import { routing } from '@/i18n/routing'
import MarketingHeader from '@/components/marketing/MarketingHeader'
import FooterSection from '@/components/marketing/sections/FooterSection'
import PublicationConsentSettings from '@/components/portfolio/PublicationConsentSettings'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function BuyerPortfolioPublicationPage({
  params,
}: {
  params?: Promise<{ locale?: string }>
}) {
  let locale = 'id'
  if (params) {
    try {
      const resolvedParams = await params
      if (resolvedParams?.locale && routing.locales.includes(resolvedParams.locale as any)) {
        locale = resolvedParams.locale
      }
    } catch {
      locale = 'id'
    }
  }

  // Safe fixed login redirect target based on validated locale
  const loginPath =
    locale === 'en'
      ? '/en/pembeli/login?next=/en/pembeli/publikasi-portofolio'
      : '/pembeli/login?next=/pembeli/publikasi-portofolio'

  let shouldRedirect = false

  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    // Strict contract: error must be strictly null (not undefined/false/''); untrimmed strict UUID
    if (authError !== null || !authData?.user) {
      shouldRedirect = true
    } else if (
      typeof authData.user.id !== 'string' ||
      !UUID_REGEX.test(authData.user.id)
    ) {
      shouldRedirect = true
    }
  } catch {
    shouldRedirect = true
  }

  if (shouldRedirect) {
    redirect(loginPath)
  }

  const backToKelasSayaPath = locale === 'en' ? '/en/pembeli/kelas-saya' : '/pembeli/kelas-saya'

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <MarketingHeader />

      <main className="flex-1 max-w-4xl w-full mx-auto pt-28 pb-16 px-4 sm:px-6">
        {/* Navigation & Header */}
        <div className="mb-6 space-y-4">
          <Link
            href={backToKelasSayaPath}
            prefetch={false}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-e17-navy transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            {locale === 'en' ? 'Back to My Classes' : 'Kembali ke Kelas Saya'}
          </Link>

          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {locale === 'en' ? 'Portfolio Publication Settings' : 'Pengaturan Publikasi Portofolio'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {locale === 'en'
                  ? 'Manage your explicit consent and privacy preferences for your public portfolio.'
                  : 'Kelola persetujuan eksplisit dan preferensi privasi portofolio publik Anda.'}
              </p>
            </div>
          </div>
        </div>

        {/* Shared Isolated Consent Settings Component */}
        <PublicationConsentSettings locale={locale} />
      </main>

      <FooterSection />
    </div>
  )
}

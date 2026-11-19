import { redirect } from 'next/navigation'
import { createClient } from '@/utils/supabase/server'
import { routing } from '@/i18n/routing'
import ChatHistoryClient from './client'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function BuyerChatHistoryPage({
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
  const loginPath = locale === 'en'
    ? '/en/pembeli/login?next=/en/pembeli/riwayat-chat'
    : '/pembeli/login?next=/pembeli/riwayat-chat'

  let shouldRedirect = false

  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    // Fail closed on error, error+data, or unauthenticated
    if (authError || !authData?.user) {
      shouldRedirect = true
    } else if (typeof authData.user.id !== 'string' || !UUID_REGEX.test(authData.user.id.trim())) {
      shouldRedirect = true
    }
  } catch {
    shouldRedirect = true
  }

  if (shouldRedirect) {
    redirect(loginPath)
  }

  // Render neutral read-only client shell with locale-only props (no serialized initialUser)
  return (
    <ChatHistoryClient
      locale={locale}
    />
  )
}

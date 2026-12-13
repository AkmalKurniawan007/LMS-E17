import { type NextRequest } from 'next/server'
import { updateSession } from '@/utils/supabase/middleware'
import createMiddleware from 'next-intl/middleware'
import { routing } from './i18n/routing'

const intlMiddleware = createMiddleware(routing)
// Recovery links explicitly select the locale in their path, even if the device prefers another.
const recoveryIntlMiddleware = createMiddleware({ ...routing, localeDetection: false })

// Next's data cache is unavailable in Proxy. Share only these two public settings per instance.
let cached: Promise<{ maintenanceMode: boolean; idleTimeoutMinutes: number }> | undefined
let expiresAt = 0
let warned = false

async function readProxySettings() {
  try {
    const base = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!base || !key) throw new Error()
    const response = await fetch(`${base}/rest/v1/global_settings?id=eq.1&select=data->maintenanceMode,data->idleTimeoutMinutes`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    })
    if (!response.ok) throw new Error()
    const [settings] = await response.json()
    if (!settings) throw new Error()
    warned = false
    const minutes = settings.idleTimeoutMinutes
    return {
      maintenanceMode: settings.maintenanceMode === true,
      idleTimeoutMinutes: Number.isInteger(minutes) && minutes >= 15 && minutes <= 10080 ? minutes : 720,
    }
  } catch {
    if (!warned) console.warn('[proxy] Pengaturan tidak dapat dibaca, menggunakan bawaan.')
    warned = true
    return { maintenanceMode: false, idleTimeoutMinutes: 720 }
  }
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname
  if (/^\/api\/(?:webhooks|cron)(?:\/|$)/.test(pathname)) return updateSession(request)
  if (!cached || Date.now() >= expiresAt) {
    expiresAt = Date.now() + 60_000
    cached = readProxySettings()
  }
  const supabaseResponse = await updateSession(request, await cached)

  // Never replace a redirect or maintenance response with a locale rewrite.
  if (supabaseResponse.status >= 300) {
    return supabaseResponse
  }

  // 2. Identify if the current route is a marketing page (needs i18n)
  const isMarketing = 
    !pathname.startsWith('/api') && 
    !pathname.startsWith('/admin') &&
    !pathname.startsWith('/auth') &&
    !pathname.startsWith('/verify') &&
    !pathname.startsWith('/mentor') &&
    !pathname.startsWith('/siswa') &&
    !pathname.startsWith('/profile') &&
    !pathname.startsWith('/login') &&
    !pathname.startsWith('/forgot-password') &&
    !pathname.startsWith('/update-password') &&
    !pathname.startsWith('/_next') &&
    !pathname.includes('.')

  if (!isMarketing) {
    return supabaseResponse
  }

  // 3. Apply next-intl middleware for marketing pages
  const isBuyerReset = /^(?:\/en)?\/pembeli\/atur-ulang-password\/?$/.test(pathname)
  const intlResponse = (isBuyerReset ? recoveryIntlMiddleware : intlMiddleware)(request)
  
  // Merge cookies from Supabase to intlResponse so auth remains valid
  supabaseResponse.cookies.getAll().forEach(cookie => {
    intlResponse.cookies.set(cookie.name, cookie.value, cookie)
  })

  return intlResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2|ttf|otf|mp4|webm|pdf|txt|xml|json|webmanifest)$).*)',
  ],
}

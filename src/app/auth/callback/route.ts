import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import type { NextRequest } from 'next/server'
import { resolveLmsPostLoginDestination } from '@/lib/lms-auth-redirect'
import { buildMarketingAuthTarget, isAuthReceiptValid, isProfileReceiptValid, isSessionValid } from '@/lib/marketing-auth-flow'

/**
 * Resolves trusted redirect origin for server callback.
 * In production, requires valid configured HTTPS NEXT_PUBLIC_SITE_URL.
 * Fails closed (returns null) on missing or invalid configuration.
 * Development fallback permitted only for local hostname.
 */
function resolveServerRedirectOrigin(request: NextRequest): string | null {
  const configured = process.env.NEXT_PUBLIC_SITE_URL
  if (configured && typeof configured === 'string') {
    try {
      const parsed = new URL(configured)
      const isHttps = parsed.protocol === 'https:'
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
      const hasValidScheme = isHttps || (process.env.NODE_ENV !== 'production' && parsed.protocol === 'http:' && isLocal)
      const hasNoCreds = !parsed.username && !parsed.password
      const hasNoPath = parsed.pathname === '/' || parsed.pathname === ''
      const hasNoQuery = !parsed.search && !parsed.hash

      if (hasValidScheme && hasNoCreds && hasNoPath && hasNoQuery) {
        return `${parsed.protocol}//${parsed.host}`
      }
    } catch {
      // invalid URL
    }
  }

  if (process.env.NODE_ENV === 'production') {
    return null
  }

  const hostname = request.nextUrl.hostname
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return request.nextUrl.origin
  }

  return null
}

export async function GET(request: NextRequest) {
  const origin = resolveServerRedirectOrigin(request)
  if (!origin) {
    return new Response('Server configuration error: NEXT_PUBLIC_SITE_URL is not configured.', {
      status: 500,
    })
  }

  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get('code')
  const nextValues = requestUrl.searchParams.getAll('next')
  const safeNext = buildMarketingAuthTarget({ next: nextValues.length === 1 ? nextValues[0] : null }, true)
  const isEn = safeNext === '/en' || safeNext.startsWith('/en/')
  const loginPath = isEn ? '/en/pembeli/login' : '/pembeli/login'

  if (!code) {
    return NextResponse.redirect(new URL(`${loginPath}?error=auth_failed&next=${encodeURIComponent(safeNext)}`, origin))
  }

  try {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options)
              )
            } catch {
              // Server component cookie limitation
            }
          },
        },
      }
    )

    // 1. Code exchange with strict envelope verification
    const exchangeRes = await supabase.auth.exchangeCodeForSession(code)
    if (
      !exchangeRes ||
      exchangeRes.error !== null ||
      !exchangeRes.data?.user?.id ||
      !isSessionValid(exchangeRes.data?.session, exchangeRes.data.user.id)
    ) {
      return NextResponse.redirect(new URL(`${loginPath}?error=auth_failed&next=${encodeURIComponent(safeNext)}`, origin))
    }

    const exchangeUserId = exchangeRes.data.user.id

    // 2. Strict receipt check and identity match with getUser
    const userRes = await supabase.auth.getUser()
    const verifiedUser = userRes?.data?.user
    if (!isAuthReceiptValid(userRes) || !verifiedUser || verifiedUser.id !== exchangeUserId) {
      return NextResponse.redirect(new URL(`${loginPath}?error=auth_failed&next=${encodeURIComponent(safeNext)}`, origin))
    }

    // 3. Own canonical profile read-only verification
    const profileRes = await supabase
      .from('users')
      .select('id, role')
      .eq('id', exchangeUserId)
      .maybeSingle()

    if (!isProfileReceiptValid(profileRes, exchangeUserId)) {
      return NextResponse.redirect(
        new URL(`${loginPath}?error=profile_unavailable&next=${encodeURIComponent(safeNext)}`, origin)
      )
    }

    const destination = resolveLmsPostLoginDestination(profileRes.data.role, safeNext)
    return NextResponse.redirect(new URL(destination, origin))
  } catch {
    return NextResponse.redirect(new URL(`${loginPath}?error=auth_failed&next=${encodeURIComponent(safeNext)}`, origin))
  }
}

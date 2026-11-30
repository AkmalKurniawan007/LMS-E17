import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'
import { isAuthReceiptValid, isSessionValid } from '@/lib/marketing-auth-flow'
import {
  isLmsProfileReceiptValid,
  resolveLmsCallbackOrigin,
  resolveLmsPostLoginDestination,
  sanitizeLmsNextPath,
} from '@/lib/lms-auth-redirect'

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url)
  const hostname = request.nextUrl?.hostname ?? requestUrl.hostname
  const requestOrigin = request.nextUrl?.origin ?? requestUrl.origin

  const origin = resolveLmsCallbackOrigin(
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NODE_ENV,
    hostname,
    requestOrigin
  )

  if (!origin) {
    return new Response(
      'Server configuration error: NEXT_PUBLIC_SITE_URL is not configured.',
      { status: 500 }
    )
  }

  const code = requestUrl.searchParams.get('code')
  const nextValues = requestUrl.searchParams.getAll('next')
  const safeNext = sanitizeLmsNextPath(nextValues.length === 1 ? nextValues[0] : null)

  const buildLoginErrorUrl = (errorCode: 'auth_failed' | 'profile_unavailable') => {
    const loginUrl = new URL('/login', origin)
    loginUrl.searchParams.set('error', errorCode)
    if (safeNext) {
      loginUrl.searchParams.set('next', safeNext)
    }
    return loginUrl
  }

  if (!code) {
    return NextResponse.redirect(buildLoginErrorUrl('auth_failed'))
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

    // 1. Exchange PKCE code and verify strict SDK session envelope
    const exchangeRes = await supabase.auth.exchangeCodeForSession(code)
    if (
      !exchangeRes ||
      exchangeRes.error !== null ||
      !exchangeRes.data?.user?.id ||
      !isSessionValid(exchangeRes.data?.session, exchangeRes.data.user.id)
    ) {
      return NextResponse.redirect(buildLoginErrorUrl('auth_failed'))
    }

    const exchangeUserId = exchangeRes.data.user.id

    // 2. Verify fresh getUser() matches exchanged user identity
    const userRes = await supabase.auth.getUser()
    const verifiedUser = userRes?.data?.user
    if (!isAuthReceiptValid(userRes) || !verifiedUser || verifiedUser.id !== exchangeUserId) {
      return NextResponse.redirect(buildLoginErrorUrl('auth_failed'))
    }

    // 3. Query canonical public.users profile (fail closed on missing/mismatched/error)
    let profileRes: unknown
    try {
      profileRes = await supabase
        .from('users')
        .select('id, role')
        .eq('id', exchangeUserId)
        .maybeSingle()
    } catch {
      return NextResponse.redirect(buildLoginErrorUrl('profile_unavailable'))
    }

    if (!isLmsProfileReceiptValid(profileRes, exchangeUserId)) {
      return NextResponse.redirect(buildLoginErrorUrl('profile_unavailable'))
    }

    // 4. Compute role-bound destination
    const destination = resolveLmsPostLoginDestination(profileRes.data.role, safeNext)
    return NextResponse.redirect(new URL(destination, origin))
  } catch {
    return NextResponse.redirect(buildLoginErrorUrl('auth_failed'))
  }
}

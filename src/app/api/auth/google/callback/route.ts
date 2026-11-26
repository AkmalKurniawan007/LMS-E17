import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse, type NextRequest } from 'next/server'
import {
  isAuthReceiptValid,
  isProfileReceiptValid,
  isSessionValid,
} from '@/lib/marketing-auth-flow'
import { sanitizeMarketingReturnPath } from '@/lib/marketing-return-path'
import { recordVerifiedSignupLead } from '@/lib/marketing-signup-lead.server'
import {
  isLmsProfileReceiptValid,
  resolveLmsCallbackOrigin,
  resolveLmsPostLoginDestination,
  sanitizeLmsNextPath,
} from '@/lib/lms-auth-redirect'
import {
  GOOGLE_OAUTH_TX_COOKIE,
  exchangeGoogleAuthorizationCode,
  readGoogleOAuthEnv,
  verifyGoogleAuthTransaction,
  type VerifiedGoogleAuthTransaction,
} from '@/lib/google-oauth.server'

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

  const clearTxCookie = (res: NextResponse): NextResponse => {
    res.cookies.set(GOOGLE_OAUTH_TX_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/api/auth/google',
      maxAge: 0,
      expires: new Date(0),
    })
    return res
  }

  const buildErrorRedirect = (
    errorCode: 'auth_failed' | 'profile_unavailable',
    tx?: VerifiedGoogleAuthTransaction
  ): NextResponse => {
    if (tx?.flow === 'lms') {
      const loginUrl = new URL('/login', origin)
      loginUrl.searchParams.set('error', errorCode)
      const safeNext = sanitizeLmsNextPath(tx.next)
      if (safeNext) {
        loginUrl.searchParams.set('next', safeNext)
      }
      return clearTxCookie(NextResponse.redirect(loginUrl))
    }

    const safeNext = tx
      ? sanitizeMarketingReturnPath(tx.next, {
          defaultPath: tx.locale === 'en' ? '/en' : '/',
          currentLocale: tx.locale,
        })
      : null
    const isEn =
      tx?.locale === 'en' ||
      safeNext === '/en' ||
      (typeof safeNext === 'string' && safeNext.startsWith('/en/'))
    const loginPath = isEn ? '/en/pembeli/login' : '/pembeli/login'
    const loginUrl = new URL(loginPath, origin)
    loginUrl.searchParams.set('error', errorCode)
    if (safeNext) {
      loginUrl.searchParams.set('next', safeNext)
    }
    return clearTxCookie(NextResponse.redirect(loginUrl))
  }

  let verifiedTx: VerifiedGoogleAuthTransaction | undefined
  try {
    const cookieStore = await cookies()
    const txCookieValue =
      request.cookies?.get?.(GOOGLE_OAUTH_TX_COOKIE)?.value ??
      cookieStore.get(GOOGLE_OAUTH_TX_COOKIE)?.value

    const code = requestUrl.searchParams.get('code')
    const queryState = requestUrl.searchParams.get('state')
    const oauthError = requestUrl.searchParams.get('error')
    const envRes = readGoogleOAuthEnv()

    if (!envRes.ok) {
      return buildErrorRedirect('auth_failed')
    }

    const txCheck = verifyGoogleAuthTransaction({
      cookieValue: txCookieValue,
      queryState,
      signingSecret: envRes.clientSecret,
      nowMs: Date.now(),
    })

    if (!txCheck.ok) {
      return buildErrorRedirect('auth_failed')
    }

    verifiedTx = txCheck.tx

    if (oauthError || !code) {
      return buildErrorRedirect('auth_failed', verifiedTx)
    }

    const redirectUri = `${origin}/api/auth/google/callback`
    const exchanged = await exchangeGoogleAuthorizationCode({
      code,
      redirectUri,
      clientId: envRes.clientId,
      clientSecret: envRes.clientSecret,
    })

    if (!exchanged.ok) {
      return buildErrorRedirect('auth_failed', verifiedTx)
    }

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

    const signInRes = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: exchanged.idToken,
      access_token: exchanged.accessToken,
      nonce: verifiedTx.rawNonce,
    })

    if (
      !signInRes ||
      signInRes.error !== null ||
      !signInRes.data?.user?.id ||
      !isSessionValid(signInRes.data?.session, signInRes.data.user.id)
    ) {
      return buildErrorRedirect('auth_failed', verifiedTx)
    }

    const userId = signInRes.data.user.id

    const userRes = await supabase.auth.getUser()
    const verifiedUser = userRes?.data?.user
    if (!isAuthReceiptValid(userRes) || !verifiedUser || verifiedUser.id !== userId) {
      return buildErrorRedirect('auth_failed', verifiedTx)
    }

    let profileRes: unknown
    try {
      profileRes = await supabase
        .from('users')
        .select('id, role')
        .eq('id', userId)
        .maybeSingle()
    } catch {
      return buildErrorRedirect('profile_unavailable', verifiedTx)
    }

    if (verifiedTx.flow === 'marketing') {
      if (!isProfileReceiptValid(profileRes, userId)) {
        return buildErrorRedirect('profile_unavailable', verifiedTx)
      }

      // New Google registrants become web_register leads (best effort, never blocks; old accounts skipped).
      await recordVerifiedSignupLead(supabase)

      const destination = sanitizeMarketingReturnPath(verifiedTx.next, {
        defaultPath: verifiedTx.locale === 'en' ? '/en' : '/',
        currentLocale: verifiedTx.locale,
      })
      return clearTxCookie(NextResponse.redirect(new URL(destination, origin)))
    }

    if (!isLmsProfileReceiptValid(profileRes, userId)) {
      return buildErrorRedirect('profile_unavailable', verifiedTx)
    }

    const destination = resolveLmsPostLoginDestination(
      profileRes.data.role,
      verifiedTx.next
    )
    return clearTxCookie(NextResponse.redirect(new URL(destination, origin)))
  } catch {
    return buildErrorRedirect('auth_failed', verifiedTx)
  }
}

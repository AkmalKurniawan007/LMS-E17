import { NextResponse, type NextRequest } from 'next/server'
import {
  resolveLmsCallbackOrigin,
  sanitizeLmsNextPath,
} from '@/lib/lms-auth-redirect'
import { sanitizeMarketingReturnPath } from '@/lib/marketing-return-path'
import {
  GOOGLE_OAUTH_TX_COOKIE,
  buildGoogleAuthorizeUrl,
  createGoogleAuthTransaction,
  readGoogleOAuthEnv,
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

  const flow = requestUrl.searchParams.get('flow') === 'lms' ? 'lms' : 'marketing'
  const locale = requestUrl.searchParams.get('locale') === 'en' ? 'en' : 'id'
  const rawNext = requestUrl.searchParams.get('next')

  const safeNext =
    flow === 'lms'
      ? sanitizeLmsNextPath(rawNext)
      : sanitizeMarketingReturnPath(rawNext, {
          defaultPath: locale === 'en' ? '/en' : '/',
          currentLocale: locale,
        })

  const envRes = readGoogleOAuthEnv()
  if (!envRes.ok) {
    if (flow === 'lms') {
      const loginUrl = new URL('/login', origin)
      loginUrl.searchParams.set('error', 'google_not_configured')
      if (safeNext) {
        loginUrl.searchParams.set('next', safeNext)
      }
      return NextResponse.redirect(loginUrl)
    }

    const isEn =
      locale === 'en' ||
      safeNext === '/en' ||
      (typeof safeNext === 'string' && safeNext.startsWith('/en/'))
    const loginPath = isEn ? '/en/pembeli/login' : '/pembeli/login'
    const loginUrl = new URL(loginPath, origin)
    loginUrl.searchParams.set('error', 'google_not_configured')
    if (safeNext) {
      loginUrl.searchParams.set('next', safeNext)
    }
    return NextResponse.redirect(loginUrl)
  }

  const tx = createGoogleAuthTransaction({
    flow,
    locale,
    next: safeNext,
    signingSecret: envRes.clientSecret,
    nowMs: Date.now(),
  })

  const redirectUri = `${origin}/api/auth/google/callback`
  const authorizeUrl = buildGoogleAuthorizeUrl({
    clientId: envRes.clientId,
    redirectUri,
    state: tx.state,
    hashedNonce: tx.hashedNonce,
  })

  const response = NextResponse.redirect(authorizeUrl)
  response.cookies.set(GOOGLE_OAUTH_TX_COOKIE, tx.cookieValue, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth/google',
    maxAge: 600,
  })

  return response
}

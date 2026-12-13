import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  SESSION_ACTIVITY_COOKIE_NAME,
  SESSION_ACTIVITY_MAX_AGE,
  idleSessionId,
  sessionActivityTime,
  isSessionIdleExpired,
} from '@/lib/session-idle'
import { parseMarketingQueryParams, sanitizeMarketingReturnPath } from '@/lib/marketing-return-path'
import { buildMarketingAuthTarget } from '@/lib/marketing-auth-flow'
import { isLmsProfileReceiptValid, resolveLmsPostLoginDestination, sanitizeLmsAreaNextPath } from '@/lib/lms-auth-redirect'

// Same scope as the document marker; a failed read is fail-open (false).
async function birthDateIsMissing(supabase: ReturnType<typeof createServerClient>, userId: string) {
  try {
    const { data: markers, error } = await supabase.from('bootcamp_document_requirements')
      .select('enrollment_id, enrollments!inner(id)').eq('user_id', userId)
      .eq('enrollments.status', 'aktif').eq('enrollments.tier', 'bootcamp')
      .eq('enrollments.enrollment_source', 'bulk_import').limit(1)
    if (!error && Array.isArray(markers)) {
      if (!markers.length) return false
      const { data: profile, error: profileError } = await supabase.from('users').select('birth_date').eq('id', userId).single()
      if (!profileError && profile) return profile.birth_date == null
    }
  } catch {
    // Same outcome as a read error.
  }
  console.warn('[bootcamp-documents] birth_date_read_failed')
  return false
}

function maintenanceResponse(path: string) {
  const headers = { 'Retry-After': '60', 'Cache-Control': 'private, no-store' }
  if (/^\/api(?:\/|$)/.test(path)) {
    return NextResponse.json({ error: 'Layanan sedang dalam pemeliharaan.' }, { status: 503, headers })
  }
  return new NextResponse(`<!doctype html><html lang="id"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>Pemeliharaan | E17 Course</title>
    <style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#f8fafc;color:#0f172a;font:1rem/1.6 system-ui}main{padding:2rem;max-width:34rem}h1{line-height:1.2}</style></head>
    <body><main><strong>E17 Course</strong><h1>Situs sedang dalam pemeliharaan</h1>
    <p>Silakan coba lagi beberapa saat nanti.</p></main></body></html>`, {
    status: 503, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  })
}

export async function updateSession(request: NextRequest, { maintenanceMode = false, idleTimeoutMinutes = 720 } = {}) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  /**
   * Helper ensuring all Supabase and idle session cookies survive redirects.
   */
  function redirectWithCookies(url: URL | string, status?: 303): NextResponse {
    const redirectRes = NextResponse.redirect(url, status)
    supabaseResponse.cookies.getAll().forEach((c) => {
      redirectRes.cookies.set(c)
    })
    return redirectRes
  }

  // Refresh session if expired - required for Server Components
  const verification = await Promise.resolve().then(() => supabase.auth.getUser())
    .catch((error: unknown) => ({ data: { user: null }, error }))
  const authError = verification.error as { name?: string; code?: string; status?: number } | null
  const unavailable = authError && authError.name !== 'AuthSessionMissingError' &&
    ![401, 403].includes(authError.status ?? 0) &&
    !['bad_jwt', 'invalid_jwt', 'session_expired', 'session_not_found', 'refresh_token_not_found', 'refresh_token_already_used'].includes(authError.code ?? '')
  const user = authError ? null : verification.data.user

  // Normalize optional /en or /id locale prefix before classification
  let strippedPath = request.nextUrl.pathname
  let currentLocale: 'en' | 'id' | undefined
  let localePrefix = ''
  if (strippedPath === '/en' || strippedPath.startsWith('/en/')) {
    currentLocale = 'en'
    localePrefix = '/en'
    strippedPath = strippedPath.slice(3) || '/'
  } else if (strippedPath === '/id' || strippedPath.startsWith('/id/')) {
    currentLocale = 'id'
    localePrefix = '/id'
    strippedPath = strippedPath.slice(3) || '/'
  }

  // Route classifications
  const isAuthPage =
    strippedPath.startsWith('/login') ||
    strippedPath.startsWith('/forgot-password') ||
    strippedPath.startsWith('/pembeli/login') ||
    strippedPath.startsWith('/pembeli/register')

  const isDashboardPage =
    strippedPath.startsWith('/admin') ||
    strippedPath.startsWith('/mentor') ||
    strippedPath.startsWith('/siswa') ||
    strippedPath.startsWith('/profile')

  const isBuyerRoute = strippedPath.startsWith('/checkout')
  const isRecoveryPage = request.nextUrl.pathname === '/update-password' || /^\/pembeli\/atur-ulang-password\/?$/.test(strippedPath)

  const exempt = /^(?:\/en)?\/pembeli\/atur-ulang-password\/?$/.test(request.nextUrl.pathname) || /^\/(?:login|forgot-password|update-password|auth\/(?:lms-)?callback)\/?$|^\/api\/(?:auth|webhooks|cron)(?:\/|$)/.test(request.nextUrl.pathname)
  const maintenanceProfile = maintenanceMode && !exempt && user
    ? await supabase.from('users').select('id, role').eq('id', user.id).single()
    : null
  if (maintenanceMode && !exempt && (maintenanceProfile?.error || maintenanceProfile?.data?.role !== 'admin')) {
    const response = maintenanceResponse(strippedPath)
    supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie))
    return response
  }

  // Answer here so polling uses the enforcement policy without refreshing activity.
  const policyRead = request.method === 'GET' && request.nextUrl.pathname === '/api/session/policy'
  if (unavailable && (policyRead || isDashboardPage || isBuyerRoute)) {
    return NextResponse.json({ error: 'Verifikasi sesi sementara tidak tersedia.' }, {
      status: 503, headers: { 'Cache-Control': 'private, no-store' },
    })
  }
  function policyResponse(active: boolean) {
    const response = NextResponse.json(active ? { idleTimeoutMinutes } : { expired: true }, {
      status: active ? 200 : 401, headers: { 'Cache-Control': 'private, no-store' },
    })
    supabaseResponse.cookies.getAll().forEach(cookie => response.cookies.set(cookie))
    return response
  }

  // Enforce inactivity timeout for authenticated users
  if (user) {
    const sessionId = idleSessionId((await supabase.auth.getSession?.())?.data.session)
    const lastActivityCookie = request.cookies.get(SESSION_ACTIVITY_COOKIE_NAME)?.value
    const now = Date.now()

    if (lastActivityCookie) {
      const lastActivity = sessionActivityTime(lastActivityCookie, sessionId)
      if (isSessionIdleExpired(lastActivity, now, idleTimeoutMinutes)) {
        await supabase.auth.signOut({ scope: 'local' })
        if (policyRead || isRecoveryPage) {
          // Public recovery must remain reachable, without copying the one-time proof into a login redirect.
          supabaseResponse.cookies.delete(SESSION_ACTIVITY_COOKIE_NAME)
          return policyRead ? policyResponse(false) : supabaseResponse
        }

        const redirectUrl = request.nextUrl.clone()
        if (isDashboardPage) {
          redirectUrl.pathname = '/login'
        } else {
          redirectUrl.pathname = localePrefix ? `${localePrefix}/pembeli/login` : '/pembeli/login'
        }
        redirectUrl.searchParams.set('reason', 'idle')
        redirectUrl.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search)

        const response = redirectWithCookies(redirectUrl)
        response.cookies.delete(SESSION_ACTIVITY_COOKIE_NAME)
        return response
      }
    }

    if (policyRead) return policyResponse(true)
    // Refresh last activity cookie on response
    supabaseResponse.cookies.set(SESSION_ACTIVITY_COOKIE_NAME, sessionId ? `${now}.${sessionId}` : String(now), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: SESSION_ACTIVITY_MAX_AGE,
    })
  } else {
    // If not authenticated, ensure no stale activity cookie remains
    if (!unavailable && request.cookies.has(SESSION_ACTIVITY_COOKIE_NAME)) {
      supabaseResponse.cookies.delete(SESSION_ACTIVITY_COOKIE_NAME)
    }
    if (policyRead) return policyResponse(false)
  }

  if (!user) {
    if (isDashboardPage) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      url.search = ''
      const next = sanitizeLmsAreaNextPath(request.nextUrl.pathname + request.nextUrl.search)
      if (next) url.searchParams.set('next', next)
      return redirectWithCookies(url)
    }
    if (isBuyerRoute) {
      const url = request.nextUrl.clone()
      url.pathname = localePrefix ? `${localePrefix}/pembeli/login` : '/pembeli/login'
      url.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search)
      return redirectWithCookies(url)
    }
  }

  if (user && isAuthPage) {
    // Allow partial profile error/recovery pages to remain reachable for authenticated users
    if (request.nextUrl.searchParams.has('error') || request.nextUrl.searchParams.get('reason') === 'idle') {
      return supabaseResponse
    }

    const isMarketingAuthPage = strippedPath === '/pembeli/login' || strippedPath === '/pembeli/register'
    // The session cookie is set before the profile action POSTs back to this page.
    if (isMarketingAuthPage && request.method === 'POST') return supabaseResponse

    if (isMarketingAuthPage || strippedPath === '/login') {
      const profile = maintenanceProfile ?? await supabase.from('users').select('id, role').eq('id', user.id).single()
      if (!isLmsProfileReceiptValid(profile, user.id)) {
        const url = request.nextUrl.clone()
        url.searchParams.set('error', 'profile_unavailable')
        return redirectWithCookies(url)
      }

      const params = request.nextUrl.searchParams
      const nextValues = params.getAll('next')
      const target = isMarketingAuthPage
        ? buildMarketingAuthTarget({ ...parseMarketingQueryParams(params), locale: currentLocale }, true)
        : nextValues.length === 1 ? nextValues[0] : null
      const destination = resolveLmsPostLoginDestination(profile.data.role, target, currentLocale)
      return redirectWithCookies(new URL(destination, request.url))
    }

    // Preserve unrelated recovery routing.
    const rawNext = request.nextUrl.searchParams.get('next')
    if (rawNext) {
      const safeNext = sanitizeMarketingReturnPath(rawNext, { defaultPath: '/', currentLocale })
      if (safeNext && safeNext !== '/' && safeNext !== '/en') {
        return redirectWithCookies(new URL(safeNext, request.url))
      }
    }

    // Otherwise, redirect to their dashboard based on role
    const { data: userData } = await supabase.from('users').select('role').eq('id', user.id).single()
    let role = userData?.role

    if (!role) {
      const { data: activeEnrollment } = await supabase
        .from('enrollments')
        .select('id')
        .eq('user_id', user.id)
        .eq('status', 'aktif')
        .limit(1)
        .maybeSingle()

      if (activeEnrollment) {
        role = 'siswa'
      }
    }

    const url = request.nextUrl.clone()
    if (!role) {
      // Marketing buyer account without LMS role
      url.pathname = localePrefix ? `${localePrefix}` : '/'
    } else {
      url.pathname = `/${role}`
    }

    return redirectWithCookies(url)
  }

  // Basic Role-Based Protection for specific routes
  if (user && isDashboardPage) {
    const { data: userData } = maintenanceProfile ?? await supabase.from('users').select('role').eq('id', user.id).single()
    let role = userData?.role

    if (!role) {
      const { data: activeEnrollment } = await supabase
        .from('enrollments')
        .select('id')
        .eq('user_id', user.id)
        .eq('status', 'aktif')
        .limit(1)
        .maybeSingle()

      if (activeEnrollment) {
        role = 'siswa'
      }
    }

    if (!role) {
      const url = request.nextUrl.clone()
      url.pathname = localePrefix ? `${localePrefix}/pembeli/kelas-saya` : '/pembeli/kelas-saya'
      url.searchParams.set('error', 'no_lms_access')
      return redirectWithCookies(url)
    }

    const path = strippedPath
    if (path.startsWith('/admin') && role !== 'admin' && role !== 'superadmin') {
      return redirectWithCookies(new URL(`/${role}`, request.url))
    }
    if (path.startsWith('/mentor') && role !== 'mentor') {
      return redirectWithCookies(new URL(`/${role}`, request.url))
    }
    if (path.startsWith('/siswa') && role !== 'siswa') {
      return redirectWithCookies(new URL(`/${role}`, request.url))
    }

    const pathname = request.nextUrl.pathname
    if (pathname === '/siswa' || pathname.startsWith('/siswa/')) {
      let missing: unknown
      try {
        const { data, error } = await supabase.rpc('my_bootcamp_missing_documents_v1')
        if (!error) missing = data
      } catch {
        // A transport failure is treated the same as an RPC error.
      }
      if (!Array.isArray(missing) || !missing.every(kind => kind === 'pas_foto' || kind === 'ijazah')) {
        console.warn('[bootcamp-documents] missing_read_failed')
      } else if (missing.length || await birthDateIsMissing(supabase, user.id)) {
        // Use the same redirect for HTML and Flight; Proxy may strip Flight headers.
        const response = redirectWithCookies(new URL('/profile/lengkapi-dokumen', request.url),
          request.method === 'GET' || request.method === 'HEAD' ? undefined : 303)
        response.headers.set('Cache-Control', 'private, no-store')
        return response
      }
    }
  }

  return supabaseResponse
}

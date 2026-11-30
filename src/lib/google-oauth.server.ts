import 'server-only'

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export const GOOGLE_OAUTH_TX_COOKIE = 'e17_google_oauth_tx'

export type GoogleOAuthFlow = 'marketing' | 'lms'
export type GoogleOAuthLocale = 'id' | 'en'

export type GoogleOAuthEnvResult =
  | { ok: true; clientId: string; clientSecret: string }
  | { ok: false; error: string }

export interface GoogleAuthTransactionPayload {
  v: 1
  state: string
  rawNonce: string
  flow: GoogleOAuthFlow
  locale: GoogleOAuthLocale
  next: string | null
  exp: number
}

export interface VerifiedGoogleAuthTransaction {
  flow: GoogleOAuthFlow
  locale: GoogleOAuthLocale
  next: string | null
  rawNonce: string
}

export type VerifyGoogleAuthTransactionResult =
  | { ok: true; tx: VerifiedGoogleAuthTransaction }
  | { ok: false }

export type ExchangeGoogleCodeResult =
  | { ok: true; idToken: string; accessToken?: string }
  | { ok: false }

export function readGoogleOAuthEnv(
  customEnv?: Record<string, string | undefined>
): GoogleOAuthEnvResult {
  const env = customEnv ?? process.env

  for (const key of [
    'GOOGLE_CLIENT_ID',
    'NEXT_PUBLIC_GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
  ]) {
    const value = env[key]
    if (
      value !== undefined &&
      (typeof value !== 'string' ||
        value !== value.trim() ||
        /[\x00-\x20\x7f]/.test(value))
    ) {
      return {
        ok: false,
        error: `Invalid ${key}: whitespace drift or control characters rejected`,
      }
    }
  }

  const rawClientId = env.GOOGLE_CLIENT_ID || env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
  const rawClientSecret = env.GOOGLE_CLIENT_SECRET

  const clientId = typeof rawClientId === 'string' ? rawClientId.trim() : ''
  const clientSecret = typeof rawClientSecret === 'string' ? rawClientSecret.trim() : ''

  if (!clientId || !clientSecret) {
    return {
      ok: false,
      error: 'Missing GOOGLE_CLIENT_ID/NEXT_PUBLIC_GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET',
    }
  }

  return {
    ok: true,
    clientId,
    clientSecret,
  }
}

export function createGoogleAuthTransaction(input: {
  flow: GoogleOAuthFlow
  locale?: GoogleOAuthLocale
  next: string | null
  signingSecret: string
  nowMs?: number
}): { cookieValue: string; state: string; hashedNonce: string } {
  if (typeof input.signingSecret !== 'string' || !input.signingSecret) {
    throw new Error('signingSecret must be a non-empty string')
  }

  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs)
      ? input.nowMs
      : Date.now()
  const flow: GoogleOAuthFlow = input.flow === 'lms' ? 'lms' : 'marketing'
  const locale: GoogleOAuthLocale = input.locale === 'en' ? 'en' : 'id'
  const state = randomBytes(32).toString('hex')
  const rawNonce = randomBytes(32).toString('base64url')
  const hashedNonce = createHash('sha256').update(rawNonce).digest('hex')

  const payload: GoogleAuthTransactionPayload = {
    v: 1,
    state,
    rawNonce,
    flow,
    locale,
    next: typeof input.next === 'string' ? input.next : null,
    exp: nowMs + 600_000,
  }

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', input.signingSecret)
    .update(encoded)
    .digest('base64url')

  return {
    cookieValue: `${encoded}.${sig}`,
    state,
    hashedNonce,
  }
}

export function verifyGoogleAuthTransaction(input: {
  cookieValue: unknown
  queryState: unknown
  signingSecret: unknown
  nowMs?: number
}): VerifyGoogleAuthTransactionResult {
  try {
    if (
      typeof input.cookieValue !== 'string' ||
      !input.cookieValue ||
      typeof input.queryState !== 'string' ||
      !input.queryState ||
      typeof input.signingSecret !== 'string' ||
      !input.signingSecret
    ) {
      return { ok: false }
    }

    const parts = input.cookieValue.split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { ok: false }
    }

    const [encoded, sig] = parts
    const expectedSig = createHmac('sha256', input.signingSecret)
      .update(encoded)
      .digest('base64url')

    const sigBuf = Buffer.from(sig, 'utf8')
    const expectedBuf = Buffer.from(expectedSig, 'utf8')
    if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
      return { ok: false }
    }

    const parsed: unknown = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    )
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false }
    }

    const payload = parsed as Record<string, unknown>
    const nowMs =
      typeof input.nowMs === 'number' && Number.isFinite(input.nowMs)
        ? input.nowMs
        : Date.now()

    if (
      payload.v !== 1 ||
      typeof payload.exp !== 'number' ||
      !Number.isFinite(payload.exp) ||
      payload.exp <= nowMs ||
      (payload.flow !== 'marketing' && payload.flow !== 'lms') ||
      (payload.locale !== 'id' && payload.locale !== 'en') ||
      typeof payload.rawNonce !== 'string' ||
      !payload.rawNonce ||
      typeof payload.state !== 'string' ||
      !payload.state ||
      (payload.next !== null && typeof payload.next !== 'string')
    ) {
      return { ok: false }
    }

    const stateBuf = Buffer.from(payload.state, 'utf8')
    const queryBuf = Buffer.from(input.queryState, 'utf8')
    if (stateBuf.length !== queryBuf.length || !timingSafeEqual(stateBuf, queryBuf)) {
      return { ok: false }
    }

    return {
      ok: true,
      tx: {
        flow: payload.flow,
        locale: payload.locale,
        next: payload.next,
        rawNonce: payload.rawNonce,
      },
    }
  } catch {
    return { ok: false }
  }
}

export function buildGoogleAuthorizeUrl(input: {
  clientId: string
  redirectUri: string
  state: string
  hashedNonce: string
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.searchParams.set('client_id', input.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', 'openid email profile')
  url.searchParams.set('state', input.state)
  url.searchParams.set('nonce', input.hashedNonce)
  url.searchParams.set('prompt', 'select_account')
  url.searchParams.set('access_type', 'online')
  return url.toString()
}

/** Read only the ID token returned by Google's server-side exchange. Supabase still validates its signature and nonce. */
export function hasVerifiedGoogleEmail(idToken: string): boolean {
  try {
    const segments = idToken.split('.')
    if (segments.length !== 3 || segments.some((part) => !part)) return false
    const claims = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'))
    return claims?.email_verified === true && typeof claims.email === 'string' && claims.email.trim().length > 0
  } catch {
    return false
  }
}

export async function exchangeGoogleAuthorizationCode(input: {
  code: string
  redirectUri: string
  clientId: string
  clientSecret: string
  fetchFn?: typeof fetch
}): Promise<ExchangeGoogleCodeResult> {
  try {
    if (
      !input.code ||
      !input.redirectUri ||
      !input.clientId ||
      !input.clientSecret
    ) {
      return { ok: false }
    }

    const doFetch = input.fetchFn ?? fetch
    const body = new URLSearchParams({
      code: input.code,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: 'authorization_code',
    }).toString()

    const res = await doFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    })

    if (!res || res.ok !== true) {
      return { ok: false }
    }

    const data = (await res.json()) as Record<string, unknown> | null
    if (
      !data ||
      typeof data !== 'object' ||
      typeof data.id_token !== 'string' ||
      !data.id_token.trim()
    ) {
      return { ok: false }
    }

    const accessToken =
      typeof data.access_token === 'string' && data.access_token.trim()
        ? data.access_token
        : undefined

    return {
      ok: true,
      idToken: data.id_token,
      accessToken,
    }
  } catch {
    return { ok: false }
  }
}

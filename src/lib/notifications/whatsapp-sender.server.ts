import 'server-only'

// WhatsApp provider adapter. v1 provider: Fonnte (unofficial gateway).
// Token and target numbers are NEVER logged, returned, or included in error codes.

export type WhatsappErrorCode =
  | 'timeout'
  | 'network'
  | `http_${number}`
  | 'provider_rejected'
  | 'config_missing'
  | 'invalid_response'
  | 'other'

export type WhatsappSendResult =
  | { ok: true; providerRef: string | null }
  | { ok: false; code: WhatsappErrorCode }

type FetchLike = (input: string, init: RequestInit) => Promise<Response>
type EnvLike = Record<string, string | undefined>

export type WhatsappSenderDeps = {
  fetch?: FetchLike
  env?: EnvLike
}

const FONNTE_URL = 'https://api.fonnte.com/send'
const TIMEOUT_MS = 10_000
const MAX_TARGETS = 10
const TARGET_PATTERN = /^62[0-9]{8,13}$/
const TOKEN_PATTERN = /^[\x21-\x7e]{8,256}$/
const PROVIDER_REF_PATTERN = /^[0-9]{1,32}$/

type FonnteConfig = { token: string; targets: string }

function readFonnteConfig(env: EnvLike): FonnteConfig | null {
  if (env.WHATSAPP_PROVIDER !== 'fonnte') return null
  const token = typeof env.FONNTE_TOKEN === 'string' ? env.FONNTE_TOKEN.trim() : ''
  if (!TOKEN_PATTERN.test(token)) return null
  const raw = typeof env.FONNTE_ADMIN_TARGETS === 'string' ? env.FONNTE_ADMIN_TARGETS : ''
  const entries = raw.split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
  if (entries.length === 0 || entries.length > MAX_TARGETS) return null
  if (!entries.every((entry) => TARGET_PATTERN.test(entry))) return null
  return { token, targets: Array.from(new Set(entries)).join(',') }
}

function providerRefFrom(body: Record<string, unknown>): string | null {
  const id = Array.isArray(body.id) ? body.id[0] : body.id
  const ref = typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : id
  return typeof ref === 'string' && PROVIDER_REF_PATTERN.test(ref) ? ref : null
}

export async function sendWhatsappText(text: string, deps: WhatsappSenderDeps = {}): Promise<WhatsappSendResult> {
  const config = readFonnteConfig(deps.env ?? process.env)
  if (!config) return { ok: false, code: 'config_missing' }
  const doFetch: FetchLike = deps.fetch ?? ((input, init) => fetch(input, init))

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, TIMEOUT_MS)
  try {
    const form = new URLSearchParams()
    form.set('target', config.targets)
    form.set('message', String(text))
    // One provider call per claim; no retry here (backoff lives in the DB).
    const response = await doFetch(FONNTE_URL, {
      method: 'POST',
      headers: { Authorization: config.token },
      body: form,
      signal: controller.signal,
      redirect: 'error',
      cache: 'no-store',
    })
    if (response.status !== 200) {
      const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 999 ? response.status : 0
      return status ? { ok: false, code: `http_${status}` } : { ok: false, code: 'invalid_response' }
    }
    let body: unknown
    try {
      body = JSON.parse(await response.text())
    } catch {
      if (timedOut) return { ok: false, code: 'timeout' }
      return { ok: false, code: 'invalid_response' }
    }
    if (!body || typeof body !== 'object' || typeof (body as { status?: unknown }).status !== 'boolean') {
      return { ok: false, code: 'invalid_response' }
    }
    const record = body as Record<string, unknown>
    if (record.status !== true) return { ok: false, code: 'provider_rejected' }
    return { ok: true, providerRef: providerRefFrom(record) }
  } catch (error) {
    if (timedOut) return { ok: false, code: 'timeout' }
    const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : undefined
    if (name === 'AbortError' || name === 'TimeoutError') return { ok: false, code: 'timeout' }
    if (error instanceof TypeError) return { ok: false, code: 'network' }
    return { ok: false, code: 'other' }
  } finally {
    clearTimeout(timer)
  }
}

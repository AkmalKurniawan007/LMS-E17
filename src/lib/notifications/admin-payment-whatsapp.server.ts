import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { sendWhatsappText, type WhatsappErrorCode, type WhatsappSenderDeps } from './whatsapp-sender.server'

// Drains admin WhatsApp notifications for `payment_settled` outbox events.
// claim (SKIP LOCKED, service_role RPC) → format → send → complete. Never throws.
// No buyer PII is ever present in claimed rows or messages.

export type AdminPaymentRow = {
  delivery_id: string
  program_name: string | null
  tier_label: string | null
  amount: number | string | null
  order_ref: string | null
  settled_at: string | null
  environment: string | null
  attempts: number | null
}

type RpcResult = { data: unknown; error: unknown }
type RpcClient = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult> }

export type DrainDeps = WhatsappSenderDeps & {
  client?: RpcClient
  createClient?: () => RpcClient
}

export type DrainResult = { claimed: number; sent: number; failed: number }

const DEFAULT_LIMIT = 10
const MAX_LIMIT = 20
const MAX_FIELD = 120
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ERROR_CODE = /^(timeout|network|http_[0-9]{3}|provider_rejected|config_missing|invalid_response|other)$/
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

function singleLine(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, ' ').trim()
}

function cap(value: string, max = MAX_FIELD): string {
  const chars = Array.from(value)
  return chars.length <= max ? value : chars.slice(0, max - 1).join('').trimEnd() + '…'
}

function formatRupiah(amount: unknown): string {
  const value = typeof amount === 'string' && /^[0-9]{1,15}$/.test(amount) ? Number(amount) : amount
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return '-'
  return 'Rp' + String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

function formatWib(value: unknown): string {
  if (typeof value !== 'string') return '-'
  const ms = Date.parse(value)
  if (!Number.isFinite(ms)) return '-'
  const d = new Date(ms + WIB_OFFSET_MS)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`
}

export function formatAdminPaymentMessage(row: AdminPaymentRow): string {
  const program = singleLine(row.program_name) || '-'
  const tier = singleLine(row.tier_label)
  const title = cap(tier ? `${program} — ${tier}` : program)
  const orderRef = typeof row.order_ref === 'string' && /^[0-9a-f]{8}$/.test(row.order_ref) ? row.order_ref : '-'
  const header = row.environment === 'sandbox' ? '💰 Pembayaran masuk (Sandbox)' : '💰 Pembayaran masuk'
  return [
    header,
    `Program: ${title}`,
    `Nominal: ${formatRupiah(row.amount)}`,
    `Order: #${orderRef}`,
    `Waktu: ${formatWib(row.settled_at)}`,
    'Cek detail di dashboard admin E17.',
  ].join('\n')
}

function clampLimit(limit: unknown): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(1, Math.trunc(limit)))
}

function isRow(value: unknown): value is AdminPaymentRow {
  return Boolean(value && typeof value === 'object' && typeof (value as { delivery_id?: unknown }).delivery_id === 'string' && UUID.test((value as { delivery_id: string }).delivery_id))
}

async function complete(client: RpcClient, deliveryId: string, ok: boolean, providerRef: string | null, code: WhatsappErrorCode | null) {
  const errorCode = ok ? null : code && ERROR_CODE.test(code) ? code : 'other'
  try {
    const { error } = await client.rpc('complete_admin_whatsapp_delivery_v1', {
      p_delivery_id: deliveryId,
      p_ok: ok,
      p_provider_ref: ok ? providerRef : null,
      p_error_code: errorCode,
    })
    // Row stays `processing` and becomes reclaimable after 5 minutes.
    if (error) console.warn('[ADMIN WA] complete_failed')
  } catch {
    console.warn('[ADMIN WA] complete_failed')
  }
}

export async function drainAdminPaymentWhatsapp(opts: { limit?: number; deps?: DrainDeps } = {}): Promise<DrainResult> {
  const result: DrainResult = { claimed: 0, sent: 0, failed: 0 }
  try {
    const deps = opts.deps ?? {}
    const client = deps.client ?? (deps.createClient ?? (createAdminClient as unknown as () => RpcClient))()
    const { data, error } = await client.rpc('claim_admin_whatsapp_deliveries_v1', { p_limit: clampLimit(opts.limit) })
    if (error || !Array.isArray(data)) {
      if (error) console.warn('[ADMIN WA] claim_failed')
      return result
    }
    result.claimed = data.length
    for (const row of data) {
      if (!isRow(row)) {
        result.failed++
        continue
      }
      let sendResult
      try {
        sendResult = await sendWhatsappText(formatAdminPaymentMessage(row), { fetch: deps.fetch, env: deps.env })
      } catch {
        sendResult = { ok: false as const, code: 'other' as const }
      }
      if (sendResult.ok) result.sent++
      else result.failed++
      await complete(client, row.delivery_id, sendResult.ok, sendResult.ok ? sendResult.providerRef : null, sendResult.ok ? null : sendResult.code)
    }
    return result
  } catch {
    console.warn('[ADMIN WA] drain_failed')
    return result
  }
}

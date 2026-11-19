/**
 * src/lib/modular-checkout.ts
 *
 * Client-safe pure types, contracts, and validation utilities for modular course checkout.
 * Zero server-only imports, zero secrets, zero side-effects.
 */

export interface ModularOrderItemSnapshot {
  id: string
  order_id?: string
  module_id: string
  program_id: string
  title: string
  price_idr: number
  sort_order: number
  created_at?: string
}

export interface ModularOrderDTO {
  id: string
  user_id: string | null
  program_id: string
  program_name: string
  tier_type: string
  tier_label: string
  amount: number
  payment_method: string
  status: string
  notes?: string | null
  admin_notes?: string | null
  payment_account_id?: string | null
  payment_proof_url?: string | null
  order_kind: 'modular' | 'legacy_bundle' | null
  module_commerce_version?: number | null
  idempotency_key?: string | null
  created_at: string
  updated_at: string
  items?: ModularOrderItemSnapshot[]
}

export interface CreateModularOrderInput {
  programId: string
  moduleIds: string[]
  paymentMethod: 'manual_transfer'
  paymentAccountId: string
  requestKey: string
}

export type CreateModularOrderResult =
  | {
      success: true
      orderId: string
      amount: number
      status: string
      isIdempotentReplay: boolean
      items: ModularOrderItemSnapshot[]
    }
  | {
      success: false
      outcome: 'not_started' | 'rejected' | 'unknown'
      error: string
      code?: 'DB_MIGRATION_REQUIRED' | 'BAD_REQUEST' | 'UNAUTHORIZED' | 'CONFLICT' | 'SERVER_ERROR' | 'UNKNOWN'
    }

export interface ConfirmModularOrderInput {
  orderId: string
  adminNotes?: string | null
  expiresAt?: string | null
  targetStatus?: 'confirmed' | 'paid'
}

export type ConfirmModularOrderResult =
  | {
      success: true
      outcome: 'confirmed'
      orderId: string
      status: 'confirmed' | 'paid'
      grantedCount: number
      alreadyConfirmed?: boolean
      warning?: string
    }
  | {
      success: false
      outcome: 'not_started'
      error: string
      code?: 'DB_MIGRATION_REQUIRED' | 'BAD_REQUEST' | 'UNAUTHORIZED' | 'NOT_FOUND'
    }
  | {
      success: false
      outcome: 'requires_review'
      error: string
    }

/** Validate the RPC's persisted receipt, never coerce an incomplete mutation acknowledgment. */
export function readModularCreationReceipt(
  value: unknown,
  input: CreateModularOrderInput,
  buyerId: string
): Extract<CreateModularOrderResult, { success: true }> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  if (!isValidUuid(r.order_id) || r.user_id !== buyerId || r.program_id !== input.programId.trim().toLowerCase()
    || r.order_kind !== 'modular' || typeof r.amount !== 'number' || !Number.isSafeInteger(r.amount) || r.amount <= 0
    || typeof r.status !== 'string' || !['pending', 'confirmed', 'paid'].includes(r.status)
    || typeof r.is_idempotent_replay !== 'boolean' || (r.status !== 'pending' && r.is_idempotent_replay !== true)
    || !Array.isArray(r.items) || r.items.length !== input.moduleIds.length || r.items.length < 1 || r.items.length > 50) return null
  const expected = new Set(input.moduleIds.map(id => id.trim().toLowerCase()))
  const seen = new Set<string>(), itemIds = new Set<string>()
  const items: ModularOrderItemSnapshot[] = []
  let amount = 0
  for (const value of r.items) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const i = value as Record<string, unknown>
    if (!isValidUuid(i.id) || itemIds.has(i.id.toLowerCase()) || !isValidUuid(i.module_id)
      || !expected.has(i.module_id.toLowerCase()) || seen.has(i.module_id.toLowerCase())
      || i.program_id !== r.program_id || (i.order_id !== undefined && i.order_id !== r.order_id)
      || typeof i.title !== 'string' || !i.title.trim() || i.title.length > 255
      || typeof i.price_idr !== 'number' || !Number.isSafeInteger(i.price_idr) || i.price_idr < 1 || i.price_idr > 1_000_000_000
      || typeof i.sort_order !== 'number' || !Number.isSafeInteger(i.sort_order) || i.sort_order < 0 || i.sort_order > 1_000_000) return null
    seen.add(i.module_id.toLowerCase()); itemIds.add(i.id.toLowerCase()); amount += i.price_idr
    if (!Number.isSafeInteger(amount)) return null
    items.push({ id: i.id, order_id: r.order_id, module_id: i.module_id.toLowerCase(), program_id: i.program_id as string, title: i.title, price_idr: i.price_idr, sort_order: i.sort_order })
  }
  if (seen.size !== expected.size || amount !== r.amount) return null
  return { success: true, orderId: r.order_id, amount, status: r.status, isIdempotentReplay: r.is_idempotent_replay, items }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isValidUuid(id: unknown): id is string {
  if (typeof id !== 'string') return false
  return UUID_REGEX.test(id.trim())
}

export function isValidRequestKey(key: unknown): key is string {
  if (typeof key !== 'string') return false
  const trimmed = key.trim()
  return trimmed.length >= 16 && trimmed.length <= 128
}

export const MODULAR_CHECKOUT_ERRORS = Object.freeze({
  MIGRATION_REQUIRED: 'Pembaruan database diperlukan: skema modular order items belum diaplikasikan di server.',
  UNAUTHORIZED: 'Anda harus login untuk melakukan transaksi pembelian.',
  ADMIN_REQUIRED: 'Hak akses administrator diperlukan untuk mengonfirmasi pesanan modular.',
  DISCONNECT_OR_UNKNOWN: 'Terjadi kegagalan komunikasi saat pemrosesan pesanan. Harap tinjau status pesanan sebelum mencoba kembali.',
})

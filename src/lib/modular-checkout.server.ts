import 'server-only'

import { createClient } from '@/utils/supabase/server'
import { verifyAdminSensitiveRead, isStrictUuid } from '@/lib/sensitive-read-auth.server'
import {
  type CreateModularOrderInput,
  type CreateModularOrderResult,
  type ConfirmModularOrderInput,
  type ConfirmModularOrderResult,
  type ModularOrderDTO,
  type ModularOrderItemSnapshot,
  isValidUuid,
  isValidRequestKey,
  readModularCreationReceipt,
  MODULAR_CHECKOUT_ERRORS,
} from './modular-checkout'

function isRpcMissingError(err: any): boolean {
  if (!err || typeof err !== 'object') return false
  const code = String(err.code || '')
  const msg = String(err.message || '').toLowerCase()
  return (
    code === '42883' ||
    msg.includes('function public.create_modular_checkout_order') ||
    msg.includes('function public.confirm_modular_checkout_order') ||
    msg.includes('could not find the function') ||
    msg.includes('function not found')
  )
}

/**
 * Creates a modular checkout order via the transactional PostgreSQL RPC.
 * Uses authenticated buyer's session client (NOT service impersonation).
 */
export async function createModularOrderAction(
  input: CreateModularOrderInput
): Promise<CreateModularOrderResult> {
  let dispatched = false
  const invalid = (error: string): CreateModularOrderResult => ({ success: false, outcome: 'not_started', error, code: 'BAD_REQUEST' })
  const unknown = (): CreateModularOrderResult => ({ success: false, outcome: 'unknown', code: 'UNKNOWN', error: MODULAR_CHECKOUT_ERRORS.DISCONNECT_OR_UNKNOWN })
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid('Data pesanan modular tidak valid')
    if (!isValidUuid(input.programId)) return invalid('Program ID tidak valid')
    if (!Array.isArray(input.moduleIds) || input.moduleIds.length === 0) return invalid('Daftar modul yang dipilih tidak boleh kosong')
    if (input.moduleIds.length > 50) return invalid('Jumlah modul yang dipilih melebihi batas 50 modul')
    const seen = new Set<string>()
    const normalizedModuleIds: string[] = []
    for (const rawId of input.moduleIds) {
      if (!isValidUuid(rawId)) return invalid('Format ID modul tidak valid')
      const norm = rawId.trim().toLowerCase()
      if (seen.has(norm)) return invalid('Modul duplikat terdeteksi dalam pilihan')
      seen.add(norm)
      normalizedModuleIds.push(norm)
    }
    if (input.paymentMethod !== 'manual_transfer') return invalid('Pesanan modular saat ini hanya mendukung transfer manual')
    if (!isValidUuid(input.paymentAccountId)) return invalid('Rekening pembayaran tidak valid')
    if (!isValidRequestKey(input.requestKey)) return invalid('Kunci permintaan harus berukuran 16-128 karakter')

    const sessionSupabase = await createClient()
    const auth = await sessionSupabase.auth.getUser()
    if (!auth || auth.error !== null || !isValidUuid(auth.data?.user?.id)) {
      return { success: false, outcome: 'not_started', error: MODULAR_CHECKOUT_ERRORS.UNAUTHORIZED, code: 'UNAUTHORIZED' }
    }
    const normalized = { ...input, programId: input.programId.trim().toLowerCase(), moduleIds: normalizedModuleIds }
    dispatched = true
    const rpcRes = await sessionSupabase.rpc('create_modular_checkout_order', {
      p_program_id: normalized.programId,
      p_module_ids: normalizedModuleIds,
      p_payment_method: 'manual_transfer',
      p_payment_account_id: input.paymentAccountId.trim().toLowerCase(),
      p_idempotency_key: input.requestKey.trim(),
    })
    if (!rpcRes || typeof rpcRes !== 'object' || !Object.hasOwn(rpcRes, 'error')) return unknown()
    if (rpcRes.error !== null) {
      // Only a structured SQL/dispatch failure with no receipt establishes no commit.
      // Message text alone could be a lost-response/transport error.
      if (rpcRes.data !== null || !rpcRes.error || typeof rpcRes.error !== 'object') return unknown()
      const code = rpcRes.error.code
      if (code === '42883' || code === 'PGRST202') {
        return { success: false, outcome: 'not_started', error: MODULAR_CHECKOUT_ERRORS.MIGRATION_REQUIRED, code: 'DB_MIGRATION_REQUIRED' }
      }
      if (typeof code === 'string' && (/^(?:22|23)[0-9A-Z]{3}$/.test(code) || code === 'P0001' || code === '42501')) {
        return { success: false, outcome: 'rejected', error: 'Idempotency conflict: Pesanan atau pilihan tidak dapat diproses. Periksa pesanan dan katalog sebelum mencoba kembali.', code: 'CONFLICT' }
      }
      return unknown()
    }
    return readModularCreationReceipt(rpcRes.data, normalized, auth.data.user.id) || unknown()
  } catch {
    return dispatched ? unknown() : { success: false, outcome: 'not_started', error: 'Gagal memulai checkout. Silakan coba beberapa saat lagi.', code: 'SERVER_ERROR' }
  }
}

/**
 * Confirms a modular checkout order via the transactional PostgreSQL RPC.
 * Dispatched strictly by authorized admin session client.
 */
export async function confirmModularOrderAction(
  input: ConfirmModularOrderInput
): Promise<ConfirmModularOrderResult> {
  let mutationDispatched = false
  try {
    if (!input || typeof input !== 'object' || !isValidUuid(input.orderId)) {
      return { success: false, outcome: 'not_started', error: 'ID pesanan tidak valid', code: 'BAD_REQUEST' }
    }

    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok) {
      return { success: false, outcome: 'not_started', error: auth.error, code: 'UNAUTHORIZED' }
    }
    const sessionClient = auth.sessionClient

    const targetStatus = input.targetStatus || 'confirmed'
    if (targetStatus !== 'confirmed' && targetStatus !== 'paid') {
      return { success: false, outcome: 'not_started', error: 'Target status tidak valid', code: 'BAD_REQUEST' }
    }

    mutationDispatched = true

    const orderId = input.orderId.trim().toLowerCase()
    const rpcRes = await sessionClient.rpc('confirm_modular_checkout_order', {
      p_order_id: orderId,
      p_admin_notes: input.adminNotes || null,
      p_expires_at: input.expiresAt || null,
      p_target_status: targetStatus,
    })

    if (rpcRes.error) {
      if (isRpcMissingError(rpcRes.error)) {
        return {
          success: false,
          outcome: 'not_started',
          error: MODULAR_CHECKOUT_ERRORS.MIGRATION_REQUIRED,
          code: 'DB_MIGRATION_REQUIRED',
        }
      }

      const msg = rpcRes.error.message || 'Kesalahan database saat konfirmasi pesanan modular'
      if (
        msg.includes('Peninjauan manual diperlukan') ||
        msg.includes('tidak lengkap') ||
        msg.includes('Ketidaksesuaian nominal')
      ) {
        return { success: false, outcome: 'requires_review', error: msg }
      }

      return { success: false, outcome: 'not_started', error: msg }
    }

    const receipt = rpcRes.data
    const count = receipt?.granted_items_count
    if (rpcRes.error !== null || !receipt || typeof receipt !== 'object' || Array.isArray(receipt)
      || receipt.order_id !== orderId || !isValidUuid(receipt.user_id) || receipt.access_granted !== true
      || typeof receipt.already_confirmed !== 'boolean'
      || (receipt.already_confirmed ? !['confirmed', 'paid'].includes(receipt.status) : receipt.status !== targetStatus)
      || (!(receipt.already_confirmed && count === undefined) && (!Number.isSafeInteger(count) || count < 1 || count > 50))) {
      return {
        success: false,
        outcome: 'requires_review',
        error: 'Respons receipt konfirmasi tidak valid dari database',
      }
    }

    return {
      success: true,
      outcome: 'confirmed',
      orderId: receipt.order_id,
      status: receipt.status,
      grantedCount: count ?? 0,
      alreadyConfirmed: receipt.already_confirmed,
      warning: receipt.already_confirmed && typeof receipt.message === 'string' ? receipt.message : undefined,
    }
  } catch (err: any) {
    if (!mutationDispatched) {
      return {
        success: false,
        outcome: 'not_started',
        error: err?.message || 'Gagal memulai proses konfirmasi',
      }
    }
    // Mutation may have completed on server before disconnect: fail closed to requires_review
    return {
      success: false,
      outcome: 'requires_review',
      error: MODULAR_CHECKOUT_ERRORS.DISCONNECT_OR_UNKNOWN,
    }
  }
}

/**
 * Fetches order along with persisted item snapshots from checkout_order_items.
 */
export async function getModularOrderWithItems(
  orderId: string
): Promise<{ success: true; order: ModularOrderDTO } | { success: false; error: string }> {
  try {
    if (!isStrictUuid(orderId)) {
      return { success: false, error: 'ID pesanan tidak valid' }
    }

    const supabase = await createClient()
    const { data: authData } = await supabase.auth.getUser()
    if (!authData?.user) {
      return { success: false, error: 'Sesi tidak ditemukan' }
    }

    const { data: order, error: orderErr } = await supabase
      .from('checkout_orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle()

    if (orderErr || !order) {
      return { success: false, error: 'Pesanan tidak ditemukan' }
    }

    // Read items via RLS (allowed for owner or admin)
    const { data: items, error: itemsErr } = await supabase
      .from('checkout_order_items')
      .select('id, order_id, module_id, program_id, title, price_idr, sort_order, created_at')
      .eq('order_id', orderId)
      .order('sort_order', { ascending: true })

    const modularOrder: ModularOrderDTO = {
      ...order,
      items: itemsErr || !items ? [] : items,
    }

    return { success: true, order: modularOrder }
  } catch (err: any) {
    return { success: false, error: err?.message || 'Gagal memuat rincian pesanan modular' }
  }
}

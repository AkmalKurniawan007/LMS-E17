'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { Tier, TIER_RANK, getVideoTier, requiresEnrollment, isEnrollmentTier } from '@/lib/access-tier'
import { sendInAppNotification, notifyAdmins } from '@/lib/notifications.server'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import type { ConfirmCheckoutOrderResult } from '@/lib/checkout-confirmation'

// Classification is containment only, never payment or entitlement authority.
// A malformed/non-null canonical marker is quarantined rather than sent through
// legacy multiwrites. SELECT * remains server-only for pre-apply compatibility.
function isCanonicalCheckoutOrder(value: any): boolean {
  return !!value && (value.intent_id != null || value.scope_hash != null ||
    (typeof value.payment_method === 'string' && /^(duitku|midtrans)/.test(value.payment_method)))
}

// ================================================================
// TYPES
// ================================================================
export type MarketingSection = {
  id: string
  section_key: string
  label: string
  data: Record<string, unknown>
  updated_at: string
  updated_by: string | null
}

export type CheckoutOrder = {
  id: string
  user_id: string | null
  program_id: string
  program_name: string
  tier_type: string
  tier_label: string
  amount: number
  payment_method: string
  status: string
  notes: string | null
  admin_notes: string | null
  confirmed_by: string | null
  confirmed_at: string | null
  created_at: string
  updated_at: string
  users?: { full_name: string; email: string } | null
  payment_proof_url: string | null
  payment_proof_uploaded_at: string | null
  payment_account_id: string | null
  video_access?: { expires_at: string | null; is_active: boolean }[] | null
  order_kind?: string | null
  intent_id?: string | null
  scope_hash?: string | null
  module_commerce_version?: number | null
  idempotency_key?: string | null
  items?: any[] | null
}

// ================================================================
// MARKETING CONTENT: Admin CMS
// ================================================================

export async function getAllMarketingContent(): Promise<MarketingSection[]> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('marketing_content')
      .select('*')
      .order('section_key')

    if (error) throw error
    return data || []
  } catch (err) {
    console.error('getAllMarketingContent error:', err)
    return []
  }
}

export async function getMarketingSection(sectionKey: string): Promise<Record<string, unknown> | null> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('marketing_content')
      .select('data')
      .eq('section_key', sectionKey)
      .single()

    if (error || !data) return null
    return data.data as Record<string, unknown>
  } catch {
    return null
  }
}

export async function updateMarketingSection(
  sectionKey: string,
  sectionData: Record<string, unknown>
) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }
    const user = auth.user

    // Cek apakah section sudah ada
    const { data: existing } = await supabase
      .from('marketing_content')
      .select('id')
      .eq('section_key', sectionKey)
      .single()

    let error;
    if (existing) {
      const { error: updateError } = await supabase
        .from('marketing_content')
        .update({
          data: sectionData,
          updated_at: new Date().toISOString(),
          updated_by: user?.id ?? null,
        })
        .eq('section_key', sectionKey)
      error = updateError;
    } else {
      const { error: insertError } = await supabase
        .from('marketing_content')
        .insert({
          section_key: sectionKey,
          label: sectionKey,
          data: sectionData,
          updated_by: user?.id ?? null,
        })
      error = insertError;
    }

    if (error) {
      console.error('updateMarketingSection error:', error)
      return { success: false, error: error.message }
    }

    revalidatePath('/')
    revalidatePath('/admin/marketing')
    return { success: true }
  } catch (err) {
    console.error('updateMarketingSection exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// ================================================================
// CHECKOUT ORDERS: Backend
// ================================================================

export async function getUserPendingOrder(programId?: string): Promise<
  { success: true; order: Pick<CheckoutOrder, 'id' | 'program_id' | 'program_name' | 'amount' | 'status' | 'payment_proof_url'> | null }
  | { success: false; error: string }
> {
  const unavailable = { success: false as const, error: 'Status pesanan belum dapat diperiksa. Silakan coba lagi nanti.' }
  try {
    const supabase = await createClient()
    const auth = await supabase.auth.getUser()
    if (!auth || auth.error !== null || !auth.data?.user || typeof auth.data.user.id !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(auth.data.user.id)) return unavailable
    const user = auth.data.user
    let query = supabase.from('checkout_orders')
      .select('id,user_id,program_id,program_name,amount,status,payment_proof_url,created_at')
      .eq('user_id', user.id).eq('status', 'pending').order('created_at', { ascending: false })
    if (programId !== undefined) {
      if (typeof programId !== 'string' || !programId.trim() || programId.length > 255) return unavailable
      query = query.eq('program_id', programId)
    }
    const receipt = await query
    if (!receipt || receipt.error !== null || !Array.isArray(receipt.data)) return unavailable
    for (const o of receipt.data) {
      if (!o || typeof o.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(o.id)
        || o.user_id !== user.id || typeof o.program_id !== 'string' || !o.program_id || typeof o.program_name !== 'string'
        || (programId !== undefined && o.program_id !== programId) || o.status !== 'pending'
        || typeof o.amount !== 'number' || !Number.isSafeInteger(o.amount) || o.amount < 0
        || (o.payment_proof_url !== null && typeof o.payment_proof_url !== 'string')) return unavailable
    }
    const o = receipt.data[0]
    return { success: true, order: o ? { id: o.id, program_id: o.program_id, program_name: o.program_name, amount: o.amount, status: o.status, payment_proof_url: o.payment_proof_url } : null }
  } catch {
    return unavailable
  }
}

export async function cancelCheckoutOrder(orderId: string, reason?: string) {
  try {
    const supabase = await createClient()
    const { isStrictUuid } = await import('@/lib/sensitive-read-auth.server')
    const auth = await supabase.auth.getUser()
    const user = auth?.data?.user
    if (!auth || auth.error !== null || !user || !isStrictUuid(user.id)) {
      return { success: false, error: 'Anda harus login.' }
    }

    // 1. Session / RLS lookup for order first
    const orderRead = await supabase
      .from('checkout_orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle()
    const order = orderRead?.data
    if (!orderRead || orderRead.error !== null || !order || order.id !== orderId) {
      return { success: false, error: 'Pesanan belum dapat diverifikasi.' }
    }
    if (isCanonicalCheckoutOrder(order)) {
      const { cancelGatewayCheckoutAction } = await import('@/app/[locale]/(marketing)/checkout/actions')
      const result = await cancelGatewayCheckoutAction(orderId)
      if (result.success === true && result.orderId === orderId && result.cancelled === true && result.outcome === 'cancelled') {
        revalidatePath('/admin/marketing/orders')
        return { success: true }
      }
      return { success: false, outcome: 'requires_review', error: 'Invoice memerlukan peninjauan. Pembayaran eksternal tidak dibatalkan; jangan membayar ulang.' }
    }

    let isOwner = false
    let isAdmin = false

    if (order && order.user_id === user.id) {
      isOwner = true
    } else {
      // Non-owner cancellation needs the same strict canonical admin boundary
      // as status updates: literal-null errors and exact profile identity.
      const { verifyAdminSensitiveRead } = await import('@/lib/sensitive-read-auth.server')
      const authAdmin = await verifyAdminSensitiveRead(supabase)
      if (authAdmin.ok) {
        isAdmin = true
      }
    }

    if (!isOwner && !isAdmin) {
      return {
        success: false,
        error: order ? 'Anda tidak memiliki hak untuk membatalkan pesanan ini.' : 'Pesanan tidak ditemukan.'
      }
    }

    if (order && order.status !== 'pending') {
      return { success: false, error: 'Hanya pesanan berstatus Menunggu yang dapat dibatalkan.' }
    }

    // 2. Perform atomic update: must still be pending to avoid concurrent approval race
    const adminClient = createAdminClient()
    let updateQuery = adminClient
      .from('checkout_orders')
      .update({
        status: 'cancelled',
        notes: reason ? `Dibatalkan: ${reason}` : (isAdmin && !isOwner ? 'Dibatalkan oleh admin' : 'Dibatalkan oleh pemesan'),
        updated_at: new Date().toISOString()
      })
      .eq('id', orderId)
      .eq('status', 'pending')

    if (!isAdmin) {
      updateQuery = updateQuery.eq('user_id', user.id)
    }

    const { data: updated, error: updateErr } = await updateQuery.select('id').maybeSingle()

    if (updateErr) {
      console.error('cancelCheckoutOrder error:', updateErr)
      return { success: false, error: updateErr.message }
    }

    if (!updated) {
      return { success: false, error: 'Pesanan tidak ditemukan atau tidak dalam status Menunggu.' }
    }

    revalidatePath('/admin/marketing/orders')
    revalidatePath('/pembeli/kelas-saya')
    revalidatePath(`/pembeli/payment/${orderId}`)
    return { success: true }
  } catch (err) {
    console.error('cancelCheckoutOrder exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// In-flight concurrency lock per user for checkout order creation
const checkoutInFlightUsers = new Set<string>()

export async function createCheckoutOrder(order: {
  programId: string
  tierType: string
  paymentMethod: string
  notes?: string
}) {
  try {
    const supabase = await createClient()
    const auth = await supabase.auth.getUser()
    const user = auth?.data?.user
    if (!auth || auth.error !== null || !user || typeof user.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) {
      return { success: false, outcome: 'not_started' as const, error: 'Anda harus login untuk melanjutkan.' }
    }

    if (checkoutInFlightUsers.has(user.id)) {
      return {
        success: false,
        error: 'Permintaan checkout sedang diproses. Silakan tunggu beberapa saat.',
      }
    }
    checkoutInFlightUsers.add(user.id)

    try {
      // Server Actions are public entrypoints: never trust the TypeScript input type.
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      if (
        !order || typeof order !== 'object' ||
        typeof order.programId !== 'string' || !uuidPattern.test(order.programId) ||
        !['junior', 'expert', 'complete'].includes(order.tierType) ||
        typeof order.paymentMethod !== 'string' || !order.paymentMethod.trim() ||
        order.paymentMethod.length > 64 ||
        (order.notes !== undefined && (typeof order.notes !== 'string' || order.notes.length > 2000))
      ) {
        return { success: false, error: 'Data pesanan tidak valid.' }
      }

      if (order.tierType === 'junior') {
        return { success: false, outcome: 'not_started' as const, error: 'Pilih modul melalui checkout modular, bukan pesanan paket utuh.' }
      }
      if (order.paymentMethod.trim() !== 'manual_transfer') {
        return { success: false, outcome: 'not_started' as const, error: 'Gateway belum tersedia melalui jalur transfer manual.' }
      }

      // Security Guard: Prevent unsupported modular order creation through legacy bundle createCheckoutOrder
      if (
        order.notes &&
        (/\[Modular:/i.test(order.notes) || /"moduleIds"/i.test(order.notes))
      ) {
        return {
          success: false,
          error: 'Pesanan modul mandiri harus diproses melalui alur checkout modular berotoritas (createModularOrder), bukan pembuatan pesanan paket utuh.',
        }
      }

      const accountMatch = typeof order.notes === 'string' ? order.notes.trim().match(/^Selected account:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i) : null
      if (!accountMatch) return { success: false, outcome: 'not_started' as const, error: 'Rekening pembayaran tidak valid atau sudah tidak aktif.' }
      const accountId = accountMatch[1].toLowerCase()

      // 1. Resolve an active tier AND active program from the authoritative catalogue.
      const { data: tierData, error: tierError } = await supabase
        .from('marketing_program_tiers')
        .select('id, label, price, program_id, is_active, marketing_programs!inner(name, is_active)')
        .eq('program_id', order.programId.toLowerCase())
        .eq('tier_type', order.tierType)
        .eq('is_active', true)
        .eq('marketing_programs.is_active', true)
        .single()

      if (tierError !== null || !tierData) {
        console.error('createCheckoutOrder tier fetch error:', tierError)
        return { success: false, error: 'Tier program tidak ditemukan.' }
      }

      const program = Array.isArray(tierData.marketing_programs)
        ? tierData.marketing_programs[0]
        : tierData.marketing_programs
      if (
        tierData.is_active !== true || program?.is_active !== true ||
        !program.name || tierData.program_id !== order.programId.toLowerCase() ||
        typeof tierData.price !== 'number' || !Number.isSafeInteger(tierData.price) || tierData.price < 0
      ) {
        return { success: false, error: 'Paket tidak tersedia atau harga katalog tidak valid.' }
      }
      const programName = program.name

      // Required exact active manual destination. Notes are a legacy storage bridge, never entitlement authority.
      const { data: accountData, error: accountError } = await supabase.from('payment_accounts')
        .select('id,is_active,method_type').eq('id', accountId).maybeSingle()
      if (accountError !== null || !accountData || accountData.id !== accountId || accountData.is_active !== true || !['bank_transfer', 'ewallet'].includes(accountData.method_type)) {
        return { success: false, outcome: 'not_started' as const, error: 'Rekening pembayaran tidak valid atau sudah tidak aktif.' }
      }

      // 3. Upgrade pricing & downgrade / repurchase prevention; reads use buyer's session/RLS.
      const TIER_RANK: Record<string, number> = { junior: 1, self_paced: 1, expert: 2, mentoring: 2, complete: 3, bootcamp: 3 }
      const { data: paidOrders, error: paidOrdersError } = await supabase
        .from('checkout_orders')
        .select('id, tier_type, amount, status, order_kind')
        .eq('user_id', user.id)
        .eq('program_id', tierData.program_id)
        .in('status', ['confirmed', 'paid'])
        .order('created_at', { ascending: false })

      if (paidOrdersError !== null || !Array.isArray(paidOrders)) {
        return { success: false, error: 'Gagal memeriksa riwayat pembayaran. Silakan coba lagi.' }
      }

      const highestPaid = paidOrders?.filter(o => o.order_kind !== 'modular' && o.tier_type !== 'modular').slice().sort(
        (a, b) => (TIER_RANK[b.tier_type] || 0) - (TIER_RANK[a.tier_type] || 0)
      )?.[0]

      let finalAmount = tierData.price
      let orderNotes = `Selected account: ${accountId}`

      if (highestPaid) {
        const highestPaidRank = TIER_RANK[highestPaid.tier_type] || 0
        const currentOrderRank = TIER_RANK[order.tierType] || 0

        if (highestPaidRank >= currentOrderRank) {
          return {
            success: false,
            error: 'Anda sudah memiliki akses ke paket ini atau paket yang lebih tinggi.',
          }
        }

        // Manual path has no audited atomic source reservation. Never spend raw paid-label credit.
        return { success: false, outcome: 'requires_review' as const, error: 'Kredit upgrade memerlukan verifikasi admin. Jangan melakukan pembayaran baru.' }
      }

      // 4. Best-effort pending reuse, not a uniqueness guarantee across concurrent INSERTs.
      // A transactional/idempotent checkout primitive is deferred to the next phase.
      const { data: pendingOrders, error: pendingOrdersError } = await supabase
        .from('checkout_orders')
        .select('id, program_id, program_name, tier_type, payment_proof_url')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })

      if (pendingOrdersError) {
        return { success: false, error: 'Gagal memeriksa pesanan tertunda. Silakan coba lagi.' }
      }

      if (pendingOrders && pendingOrders.length > 0) {
        // Cek apakah ada pending order untuk program yang sama
        const sameProgramOrder = pendingOrders.find(o => o.program_id === tierData.program_id)

        if (sameProgramOrder) {
          // Jika sudah upload bukti pembayaran, jangan buat baru
          if (sameProgramOrder.payment_proof_url) {
            return {
              success: false,
              error: 'Anda sudah mengunggah bukti pembayaran untuk pesanan ini dan sedang menunggu verifikasi admin.',
              orderId: sameProgramOrder.id,
              hasProof: true
            }
          }

          // Jika BELUM upload bukti transfer: Perbarui pesanan yang sudah ada (tidak bikin duplikat)
          // Elevated writes only after verified session and catalogue resolution.
          // Recheck ownership/status/proof in the UPDATE, not just the earlier SELECT.
          const adminClient = createAdminClient()
          const { data: updatedOrder, error: updateErr } = await adminClient
            .from('checkout_orders')
            .update({
              tier_type: order.tierType,
              tier_label: tierData.label,
              amount: finalAmount,
              payment_method: order.paymentMethod.trim(),
              notes: orderNotes || null,
              updated_at: new Date().toISOString()
            })
            .eq('id', sameProgramOrder.id)
            .eq('user_id', user.id)
            .eq('program_id', tierData.program_id)
            .eq('status', 'pending')
            .is('payment_proof_url', null)
            .select('id')
            .maybeSingle()

          if (updateErr || !updatedOrder) {
            console.error('update existing pending order error:', updateErr)
            return { success: false, error: 'Pesanan telah berubah. Muat ulang sebelum melanjutkan.' }
          }

          revalidatePath('/admin/marketing/orders')
          revalidatePath('/pembeli/kelas-saya')
          return { success: true, orderId: sameProgramOrder.id, isReused: true }
        }

        // Jika ada pending order untuk program lain yang belum selesai:
        const unpaidOther = pendingOrders[0]
        if (!unpaidOther.payment_proof_url) {
          return {
            success: false,
            error: `Anda masih memiliki pesanan yang belum diselesaikan (${unpaidOther.program_name}). Harap selesaikan atau batalkan pesanan tersebut terlebih dahulu agar pembayaran tidak menumpuk.`,
            orderId: unpaidOther.id,
            hasProof: false
          }
        }
      }

      // 5. Direct session INSERT is revoked by phase 4A. Whitelist every field;
      // never spread caller input into an elevated write (amount/user/status are server-owned).
      const adminClient = createAdminClient()
      const { data, error } = await adminClient
        .from('checkout_orders')
        .insert({
          user_id: user.id,
          program_id: tierData.program_id,
          program_name: programName,
          tier_type: order.tierType,
          tier_label: tierData.label,
          amount: finalAmount,
          payment_method: order.paymentMethod.trim(),
          notes: orderNotes || null,
          status: 'pending'
        })
        .select('id')
        .single()

      if (error || !data) {
        console.error('createCheckoutOrder error:', error)
        return { success: false, error: error?.message || 'Gagal membuat order' }
      }

      // Kirim notifikasi konfirmasi pembuatan pesanan ke pembeli
      try {
        await sendInAppNotification({
          userId: user.id,
          title: `Pesanan Baru: ${programName}`,
          message: `Pesanan paket ${tierData.label} berhasil dibuat. Total tagihan: Rp ${new Intl.NumberFormat('id-ID').format(finalAmount)}. Silakan selesaikan pembayaran.`,
          actionUrl: `/pembeli/payment/${data.id}`,
        })
      } catch (notifErr) {
        console.warn('Failed to send order creation notification:', notifErr)
      }

      revalidatePath('/admin/marketing/orders')
      revalidatePath('/pembeli/kelas-saya')
      return { success: true, orderId: data.id }
    } finally {
      checkoutInFlightUsers.delete(user.id)
    }
  } catch (err) {
    console.error('createCheckoutOrder exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function getAllOrders(filter?: {
  status?: string
  programId?: string
}): Promise<CheckoutOrder[]> {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return []

    let query = supabase
      .from('checkout_orders')
      .select('*, users!checkout_orders_user_id_fkey(full_name, email), video_access(expires_at, is_active)')
      .order('created_at', { ascending: false })

    if (filter?.status) {
      query = query.eq('status', filter.status)
    }
    if (filter?.programId) {
      query = query.eq('program_id', filter.programId)
    }

    const { data, error } = await query
    if (error) throw error
    return (data || []) as CheckoutOrder[]
  } catch (err) {
    console.error('getAllOrders error:', err)
    return []
  }
}

export async function getOrderForPayment(orderId: string) {
  try {
    const supabase = await createClient();
    const validId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)
    const auth = await supabase.auth.getUser()
    if (!validId(orderId) || !auth || auth.error !== null || !validId(auth.data?.user?.id)) {
      return { success: false, error: 'Akun atau pesanan belum dapat diverifikasi.' }
    }
    const user = auth.data.user
    // Server-only legacy-compatible row read. Only the explicit public DTO below leaves this action.
    const receipt = await supabase.from('checkout_orders').select('*')
      .eq('id', orderId).eq('user_id', user.id).single()
    const data = receipt?.data
    if (!receipt || receipt.error !== null || !data || data.id !== orderId.toLowerCase() || data.user_id !== user.id
      || typeof data.program_id !== 'string' || typeof data.status !== 'string' || typeof data.payment_method !== 'string'
      || typeof data.amount !== 'number' || !Number.isSafeInteger(data.amount) || data.amount < 0) {
      return { success: false, error: 'Detail pesanan belum dapat diverifikasi.' }
    }
    if (isCanonicalCheckoutOrder(data)) {
      if (data.payment_method === 'midtrans') {
        const { getOwnedMidtransPayment } = await import('@/lib/payments/midtrans-checkout.server')
        const result = await getOwnedMidtransPayment(data.id)
        if (!result.success || result.payment.orderId !== data.id || result.payment.programId !== data.program_id || result.payment.amount !== data.amount) {
          return { success: false, error: 'Invoice belum dapat diverifikasi. Jangan melakukan pembayaran baru.' }
        }
        const p = result.payment
        return { success: true, order: {
          id: p.orderId, program_id: p.programId, tier_type: p.tierType, amount: p.amount,
          status: p.paymentState, payment_method: 'midtrans', order_kind: p.orderKind,
          access_granted: false, midtransPayment: p,
        } }
      }
      if (!['duitku', 'duitku_sandbox', 'duitku_production'].includes(data.payment_method)) {
        return { success: false, error: 'Provider pesanan belum dapat diverifikasi. Hubungi admin; jangan melakukan pembayaran baru.' }
      }
      const { getGatewayPaymentAction } = await import('@/app/[locale]/(marketing)/checkout/actions')
      const result = await getGatewayPaymentAction(data.id)
      if (result.success !== true || result.payment.orderId !== data.id || result.payment.amount !== data.amount) {
        return { success: false, error: 'Invoice belum dapat diverifikasi. Jangan melakukan pembayaran baru.' }
      }
      const p = result.payment
      return { success: true, order: {
        id: p.orderId, program_id: p.programId, program_name: p.programName,
        tier_type: p.tierType, amount: p.amount, status: p.orderStatus,
        payment_method: 'duitku', order_kind: p.orderKind, access_granted: false,
        gatewayPayment: p,
      } }
    }
    let items: unknown[] | undefined
    if (data.order_kind === 'modular') {
      const snapshots = await supabase.from('checkout_order_items')
        .select('id,order_id,module_id,program_id,title,price_idr,sort_order').eq('order_id', orderId).order('sort_order', { ascending: true })
      const seen = new Set<string>()
      if (!snapshots || snapshots.error !== null || !Array.isArray(snapshots.data) || snapshots.data.length < 1 || snapshots.data.length > 50) return { success: false, error: 'Rincian modul belum dapat diverifikasi.' }
      let total = 0
      for (const i of snapshots.data) {
        if (!i || !validId(i.id) || !validId(i.module_id) || seen.has(i.module_id) || i.order_id !== data.id || i.program_id !== data.program_id
          || typeof i.title !== 'string' || !i.title.trim() || typeof i.price_idr !== 'number' || !Number.isSafeInteger(i.price_idr) || i.price_idr <= 0
          || typeof i.sort_order !== 'number' || !Number.isSafeInteger(i.sort_order) || i.sort_order < 0) return { success: false, error: 'Rincian modul belum dapat diverifikasi.' }
        seen.add(i.module_id); total += i.price_idr
      }
      if (!Number.isSafeInteger(total) || total !== data.amount) return { success: false, error: 'Nominal pesanan belum dapat diverifikasi.' }
      items = snapshots.data.map(i => ({ id: i.id, order_id: i.order_id, module_id: i.module_id, program_id: i.program_id, title: i.title, price_idr: i.price_idr, sort_order: i.sort_order }))
    }
    return { success: true, order: {
      id: data.id, program_id: data.program_id, program_name: data.program_name, tier_type: data.tier_type, tier_label: data.tier_label,
      amount: data.amount, status: data.status, payment_method: data.payment_method, notes: data.notes, created_at: data.created_at,
      payment_proof_url: data.payment_proof_url, payment_proof_uploaded_at: data.payment_proof_uploaded_at,
      payment_account_id: data.payment_account_id, access_granted: data.access_granted === true,
      rejected_reason: data.rejected_reason, order_kind: data.order_kind, items,
    } }
  } catch {
    return { success: false, error: 'Detail pesanan belum dapat dimuat. Silakan coba lagi nanti.' }
  }
}

export async function updateOrderStatus(
  orderId: string,
  status: string,
  adminNotes?: string,
  rejectedReason?: string,
  expiresAt?: string | null
) {
  function isMissingNonaktifEnum(err: any): boolean {
    if (!err || typeof err !== 'object') return false
    const code = typeof err.code === 'string' ? err.code.toUpperCase() : ''
    if (code !== '22P02') return false
    const msg = typeof err.message === 'string' ? err.message : ''
    return /^invalid input value for enum (?:(?:"?[a-zA-Z0-9_]+"?)?\.)?"?enrollment_status"?: "nonaktif"$/i.test(msg)
  }

  try {
    const serverSupabase = await createClient()
    const { verifyAdminSensitiveRead } = await import('@/lib/sensitive-read-auth.server')
    const auth = await verifyAdminSensitiveRead(serverSupabase)
    if (!auth.ok) {
      return { success: false, error: 'Unauthorized: Hak admin belum dapat diverifikasi.' }
    }
    const user = auth.user

    if (status === 'confirmed' || status === 'paid') {
      return {
        success: false,
        error: 'Konfirmasi dan persetujuan pembayaran pesanan harus diproses melalui fungsi confirmCheckoutOrder.',
      }
    }

    const ALLOWED_ORDER_STATUSES = ['rejected', 'cancelled'] as const
    if (!ALLOWED_ORDER_STATUSES.some(allowedStatus => allowedStatus === status)) {
      return { success: false, error: 'Status pesanan tidak valid.' }
    }

    const target = await serverSupabase.from('checkout_orders').select('*').eq('id', orderId).maybeSingle()
    if (!target || target.error !== null || !target.data || target.data.id !== orderId) {
      return { success: false, error: 'Pesanan belum dapat diverifikasi.' }
    }
    if (isCanonicalCheckoutOrder(target.data)) {
      return { success: false, outcome: 'requires_review', error: 'Status invoice canonical harus diperiksa melalui rekonsiliasi, bukan perubahan status manual.' }
    }
    const supabase = createAdminClient() // Legacy-only mutations after checked classification

    const updateData: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
      access_granted: false,
    }

    if (adminNotes !== undefined) {
      updateData.admin_notes = adminNotes
    }

    if (status === 'rejected' && rejectedReason !== undefined) {
      updateData.rejected_reason = rejectedReason
    }

    // Cabut akses video jika pesanan dibatalkan atau ditolak
    const { error: videoErr } = await supabase
      .from('video_access')
      .update({ is_active: false })
      .eq('order_id', orderId)

    if (videoErr) {
      console.error('updateOrderStatus video revoke error:', videoErr)
      return { success: false, error: videoErr.message || 'Gagal mencabut akses video.' }
    }

    // Cabut pendaftaran kelas LMS (enrollments) jika pesanan dibatalkan atau ditolak
    // Hanya perbarui enrollment yang memiliki tautan eksplisit (checkout_order_id === orderId)
    const statusReason = status === 'rejected'
      ? (rejectedReason ? `Pesanan ditolak: ${rejectedReason}` : 'Pesanan ditolak oleh admin')
      : 'Pesanan dibatalkan'

    const { error: enrollUpdateErr } = await supabase
      .from('enrollments')
      .update({
        status: 'nonaktif' as any,
        status_reason: statusReason,
      })
      .eq('checkout_order_id', orderId)
      .select('id')

    if (enrollUpdateErr) {
      if (isMissingNonaktifEnum(enrollUpdateErr)) {
        // Fallback jika enum enrollment_status di DB belum di-migrate memiliki value 'nonaktif'
        console.warn('Gagal update status enrollments ke nonaktif, mencoba fallback ke mengundurkan diri:', enrollUpdateErr.message)
        const { error: legacyErr } = await supabase
          .from('enrollments')
          .update({
            status: 'mengundurkan diri' as any,
            status_reason: statusReason,
          })
          .eq('checkout_order_id', orderId)
          .select('id')

        if (legacyErr) {
          console.error('updateOrderStatus legacy enrollment fallback error:', legacyErr)
          return { success: false, error: legacyErr.message || 'Gagal memperbarui status pendaftaran.' }
        }
      } else {
        console.error('updateOrderStatus enrollment update error:', enrollUpdateErr)
        return { success: false, error: enrollUpdateErr.message || 'Gagal memperbarui status pendaftaran.' }
      }
    }

    const { data: updatedOrder, error } = await supabase
      .from('checkout_orders')
      .update(updateData)
      .eq('id', orderId)
      .select('id')
      .maybeSingle()

    if (error) {
      console.error('updateOrderStatus error:', error)
      return { success: false, error: error.message }
    }

    if (
      !updatedOrder ||
      typeof updatedOrder !== 'object' ||
      Array.isArray(updatedOrder) ||
      typeof (updatedOrder as any).id !== 'string' ||
      (updatedOrder as any).id !== orderId
    ) {
      return { success: false, error: 'Pesanan tidak ditemukan atau tidak dapat diperbarui.' }
    }

    // Kirim notifikasi otomatis sesuai perubahan status (Ditolak / Dibatalkan)
    try {
      const { data: ord, error: ordErr } = await supabase
        .from('checkout_orders')
        .select('user_id, program_name')
        .eq('id', orderId)
        .single()

      if (!ordErr && ord?.user_id) {
        if (status === 'rejected') {
          await sendInAppNotification({
            userId: ord.user_id,
            title: 'Pembayaran Memerlukan Tindakan ⚠️',
            message: `Bukti transfer Anda belum dapat diverifikasi. Alasan: ${rejectedReason || 'Bukti transfer tidak valid atau tidak terbaca'}. Silakan unggah kembali bukti pembayaran yang benar.`,
            actionUrl: `/pembeli/payment/${orderId}`,
          })
        } else if (status === 'cancelled') {
          await sendInAppNotification({
            userId: ord.user_id,
            title: 'Pesanan Dibatalkan',
            message: `Pesanan Anda untuk ${ord.program_name || 'program'} telah dibatalkan.`,
            actionUrl: '/',
          })
        }
      }
    } catch (notifErr) {
      console.warn('Failed to send status update notification:', notifErr)
    }

    revalidatePath('/admin/marketing/orders')
    revalidatePath('/siswa')
    revalidatePath('/siswa/video')
    revalidatePath('/pembeli/kelas-saya')
    return { success: true }
  } catch (err) {
    console.error('updateOrderStatus exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function confirmCheckoutOrder(
  orderId: string,
  batchId?: string | null,
  adminNotes?: string,
  expiresAt?: string | null,
  targetStatus: 'confirmed' | 'paid' = 'confirmed'
): Promise<ConfirmCheckoutOrderResult> {
  let mutationMayHaveStarted = false
  try {
    const { verifyAdminSensitiveRead, isStrictUuid } = await import('@/lib/sensitive-read-auth.server')
    const {
      parseAndValidateExpiry,
      validateAdminNotes,
      UNKNOWN_CONFIRMATION_MESSAGE,
      CANONICAL_VIDEO_TIERS,
      SUPPORTED_PRIOR_VIDEO_TIERS,
      CANONICAL_ENROLLMENT_TIERS,
      SAFE_TIER_RANK,
    } = await import('@/lib/checkout-confirmation')

    const auth = await verifyAdminSensitiveRead()
    if (!auth.ok) {
      return { success: false, outcome: 'not_started', error: auth.error }
    }
    const sessionClient = auth.sessionClient
    const verifiedAdminId = auth.userId

    if (targetStatus !== 'confirmed' && targetStatus !== 'paid') {
      return { success: false, outcome: 'not_started', error: 'Target status tidak valid.' }
    }

    if (!isStrictUuid(orderId)) {
      return { success: false, outcome: 'not_started', error: 'ID pesanan tidak valid.' }
    }

    const normalizedBatchId = batchId === undefined || batchId === null || batchId === '' ? null : batchId
    if (normalizedBatchId !== null && !isStrictUuid(normalizedBatchId)) {
      return { success: false, outcome: 'not_started', error: 'ID batch tidak valid.' }
    }

    const notesCheck = validateAdminNotes(adminNotes)
    if (!notesCheck.valid) {
      return { success: false, outcome: 'not_started', error: notesCheck.error }
    }
    const sanitizedNotes = notesCheck.notes

    const expiryCheck = parseAndValidateExpiry(expiresAt)
    if (!expiryCheck.valid) {
      return { success: false, outcome: 'not_started', error: expiryCheck.error }
    }
    const parsedExpiresAtIso = expiryCheck.iso

    // Pre-flight session read order
    const { data: orderData, error: fetchOrderError } = await sessionClient
      .from('checkout_orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle()

    if (
      fetchOrderError !== null ||
      !orderData ||
      typeof orderData !== 'object' ||
      Array.isArray(orderData) ||
      orderData.id !== orderId
    ) {
      return { success: false, outcome: 'not_started', error: 'Pesanan tidak ditemukan.' }
    }

    if (isCanonicalCheckoutOrder(orderData)) {
      return { success: false, outcome: 'requires_review', error: 'Pesanan canonical tidak dapat disetujui manual. Periksa pembayaran melalui rekonsiliasi; otorisasi manfaat manual memerlukan alur canonical tersendiri.' }
    }

    // DISPATCH: Modular order confirmation path
    // Modular orders have no batch requirements, mint module grants directly from persisted items,
    // and NEVER mint video_access or LMS enrollments.
    if ((orderData as any).order_kind === 'modular') {
      const { confirmModularOrderAction } = await import('@/lib/modular-checkout.server')
      const modRes = await confirmModularOrderAction({
        orderId,
        adminNotes: sanitizedNotes,
        expiresAt: parsedExpiresAtIso,
        targetStatus,
      })
      if (!modRes.success) {
        return modRes
      }
      return {
        success: true,
        outcome: 'confirmed',
        orderId: modRes.orderId,
        status: modRes.status,
        warning: modRes.warning,
      }
    }

    if (!orderData.user_id || !isStrictUuid(orderData.user_id)) {
      return { success: false, outcome: 'not_started', error: 'Pesanan tidak memiliki user yang valid.' }
    }

    if (typeof orderData.program_id !== 'string' || orderData.program_id.trim() === '') {
      return { success: false, outcome: 'not_started', error: 'Program pesanan tidak valid.' }
    }

    const validTiers: Tier[] = ['junior', 'expert', 'complete']
    if (!orderData.tier_type || !validTiers.includes(orderData.tier_type as Tier)) {
      return { success: false, outcome: 'not_started', error: 'Tipe tier tidak valid.' }
    }
    const tierType = orderData.tier_type as Tier
    const expectedVideoTier = getVideoTier(tierType)

    if (tierType === 'junior') {
      if (normalizedBatchId !== null) {
        return { success: false, outcome: 'not_started', error: 'Paket junior tidak menggunakan batch kelas.' }
      }
    } else {
      if (normalizedBatchId === null) {
        return { success: false, outcome: 'not_started', error: `Batch kelas harus dipilih untuk paket ${tierType}.` }
      }
    }

    if (orderData.status !== 'pending') {
      return { success: false, outcome: 'not_started', error: 'Pesanan sudah diproses.' }
    }

    if (!orderData.payment_proof_url || typeof orderData.payment_proof_url !== 'string' || orderData.payment_proof_url.trim() === '') {
      return { success: false, outcome: 'not_started', error: 'Bukti bayar belum diunggah.' }
    }

    // Pre-flight binding check for live mentoring tiers
    if (tierType === 'expert' || tierType === 'complete') {
      const { data: mktProgram, error: mktProgError } = await sessionClient
        .from('marketing_programs')
        .select('id, lms_program_id')
        .eq('id', orderData.program_id)
        .maybeSingle()

      if (
        mktProgError !== null ||
        !mktProgram ||
        typeof mktProgram !== 'object' ||
        Array.isArray(mktProgram) ||
        mktProgram.id !== orderData.program_id ||
        !mktProgram.lms_program_id ||
        !isStrictUuid(mktProgram.lms_program_id)
      ) {
        return { success: false, outcome: 'not_started', error: 'Paket belum dipetakan ke program LMS yang valid.' }
      }

      const { data: batchRow, error: batchError } = await sessionClient
        .from('batches')
        .select('id, program_id')
        .eq('id', normalizedBatchId)
        .maybeSingle()

      if (
        batchError !== null ||
        !batchRow ||
        typeof batchRow !== 'object' ||
        Array.isArray(batchRow) ||
        batchRow.id !== normalizedBatchId ||
        batchRow.program_id !== mktProgram.lms_program_id
      ) {
        return { success: false, outcome: 'not_started', error: 'Batch tidak sesuai dengan program yang dibeli.' }
      }
    }

    // Strict prior video receipt verification
    const { data: priorVideo, error: priorVideoError } = await sessionClient
      .from('video_access')
      .select('id, user_id, program_id, tier, is_active, expires_at')
      .eq('user_id', orderData.user_id)
      .eq('program_id', orderData.program_id)
      .maybeSingle()

    if (priorVideoError !== null) {
      return { success: false, outcome: 'not_started', error: 'Gagal memverifikasi hak akses video sebelumnya.' }
    }

    if (priorVideo !== null) {
      if (
        typeof priorVideo !== 'object' ||
        Array.isArray(priorVideo) ||
        !isStrictUuid(priorVideo.id) ||
        priorVideo.user_id !== orderData.user_id ||
        priorVideo.program_id !== orderData.program_id ||
        typeof priorVideo.tier !== 'string' ||
        !SUPPORTED_PRIOR_VIDEO_TIERS.has(priorVideo.tier) ||
        typeof priorVideo.is_active !== 'boolean'
      ) {
        return { success: false, outcome: 'not_started', error: 'Data hak akses video sebelumnya tidak valid.' }
      }

      if (priorVideo.expires_at !== null) {
        const priorExpiry = typeof priorVideo.expires_at === 'string' ? parseAndValidateExpiry(priorVideo.expires_at, 0) : null
        if (!priorExpiry?.valid || priorExpiry.iso === null) {
          return { success: false, outcome: 'not_started', error: 'Data kedaluwarsa video sebelumnya tidak valid.' }
        }
      }

      // Check baseline video conflict downgrade:
      // Baseline SQL only updates tier = 'expert' on live mentoring purchase.
      // If purchase is live (expert or complete) AND prior video tier rank is > expert rank (e.g. bootcamp rank 4),
      // SQL would overwrite higher tier to expert. Fail closed before dispatch:
      if (tierType !== 'junior' && (SAFE_TIER_RANK[priorVideo.tier] || 0) > (SAFE_TIER_RANK['expert'] || 0)) {
        return {
          success: false,
          outcome: 'not_started',
          error: `Pengguna telah memiliki hak akses video dengan tier yang lebih tinggi (${priorVideo.tier}). Konfirmasi dibatalkan untuk mencegah penurunan tier.`,
        }
      }

      // Check lifetime UI request vs retained finite expiry:
      if (parsedExpiresAtIso === null && priorVideo.expires_at !== null) {
        return {
          success: false,
          outcome: 'not_started',
          error: 'Pengguna memiliki akses video dengan tanggal kedaluwarsa terbatas. Akses tidak dapat diubah menjadi lifetime melalui konfirmasi pesanan.',
        }
      }
    }

    // Strict prior enrollment receipt verification (live mentoring tiers)
    let priorEnrollment: any = null
    if (tierType === 'expert' || tierType === 'complete') {
      const { data: pEnroll, error: pEnrollError } = await sessionClient
        .from('enrollments')
        .select('id, user_id, batch_id, status, tier, enrollment_source, checkout_order_id')
        .eq('user_id', orderData.user_id)
        .eq('batch_id', normalizedBatchId)
        .maybeSingle()

      if (pEnrollError !== null) {
        return { success: false, outcome: 'not_started', error: 'Gagal memverifikasi pendaftaran batch sebelumnya.' }
      }

      if (pEnroll !== null) {
        if (
          typeof pEnroll !== 'object' ||
          Array.isArray(pEnroll) ||
          !isStrictUuid(pEnroll.id) ||
          pEnroll.user_id !== orderData.user_id ||
          pEnroll.batch_id !== normalizedBatchId ||
          typeof pEnroll.status !== 'string' ||
          !['aktif', 'lulus', 'tidak lulus', 'mengundurkan diri', 'tidak_lulus', 'mengundurkan_diri', 'nonaktif'].includes(pEnroll.status) ||
          typeof pEnroll.tier !== 'string' ||
          !CANONICAL_ENROLLMENT_TIERS.has(pEnroll.tier) ||
          typeof pEnroll.enrollment_source !== 'string' ||
          !['manual_admin', 'web_checkout', 'bulk_import', 'marketing'].includes(pEnroll.enrollment_source) ||
          !('checkout_order_id' in pEnroll) ||
          (pEnroll.checkout_order_id !== null && !isStrictUuid(pEnroll.checkout_order_id))
        ) {
          return { success: false, outcome: 'not_started', error: 'Data pendaftaran kelas live sebelumnya tidak valid.' }
        }
        // The referenced RPC upgrades tier but does not reactivate an existing enrollment.
        if (pEnroll.status !== 'aktif') {
          return { success: false, outcome: 'not_started', error: 'Pendaftaran kelas yang sudah ada tidak aktif. Periksa pendaftaran sebelum konfirmasi pembayaran.' }
        }
        priorEnrollment = pEnroll
      }
    }

    // Call RPC
    let rpcData: unknown = null
    try {
      mutationMayHaveStarted = true
      const rpcResponse = await sessionClient.rpc('confirm_checkout_order', {
        p_order_id: orderId,
        p_batch_id: normalizedBatchId,
        p_admin_notes: sanitizedNotes,
        p_expires_at: parsedExpiresAtIso,
      })

      if (!rpcResponse || typeof rpcResponse !== 'object' || Array.isArray(rpcResponse)) {
        return { success: false, outcome: 'requires_review', error: UNKNOWN_CONFIRMATION_MESSAGE }
      }

      if (rpcResponse.error !== null) {
        console.error('confirm_checkout_order rpc error:', rpcResponse.error)
        return { success: false, outcome: 'requires_review', error: UNKNOWN_CONFIRMATION_MESSAGE }
      }

      if (!('data' in rpcResponse)) {
        return { success: false, outcome: 'requires_review', error: UNKNOWN_CONFIRMATION_MESSAGE }
      }

      rpcData = rpcResponse.data

      if (tierType === 'junior') {
        if (rpcData !== null) {
          return { success: false, outcome: 'requires_review', error: UNKNOWN_CONFIRMATION_MESSAGE }
        }
      } else {
        if (typeof rpcData !== 'string' || !isStrictUuid(rpcData)) {
          return { success: false, outcome: 'requires_review', error: UNKNOWN_CONFIRMATION_MESSAGE }
        }
      }
    } catch (rpcErr) {
      console.error('confirm_checkout_order rpc exception:', rpcErr)
      return { success: false, outcome: 'requires_review', error: UNKNOWN_CONFIRMATION_MESSAGE }
    }

    // Post-condition read verification via sessionClient
    const { data: postOrder, error: postOrderError } = await sessionClient
      .from('checkout_orders')
      .select('id, user_id, program_id, tier_type, status, access_granted, confirmed_by')
      .eq('id', orderId)
      .maybeSingle()

    if (
      postOrderError !== null ||
      !postOrder ||
      typeof postOrder !== 'object' ||
      Array.isArray(postOrder) ||
      postOrder.id !== orderId ||
      postOrder.user_id !== orderData.user_id ||
      postOrder.program_id !== orderData.program_id ||
      postOrder.tier_type !== orderData.tier_type ||
      postOrder.status !== 'confirmed' ||
      postOrder.access_granted !== true ||
      postOrder.confirmed_by !== verifiedAdminId
    ) {
      return { success: false, outcome: 'requires_review', error: 'Verifikasi status pesanan gagal setelah konfirmasi.' }
    }

    const { data: videoAccess, error: videoError } = await sessionClient
      .from('video_access')
      .select('id, user_id, program_id, tier, order_id, is_active, expires_at')
      .eq('user_id', orderData.user_id)
      .eq('program_id', orderData.program_id)
      .maybeSingle()

    if (
      videoError !== null ||
      !videoAccess ||
      typeof videoAccess !== 'object' ||
      Array.isArray(videoAccess) ||
      !isStrictUuid(videoAccess.id) ||
      (priorVideo !== null && videoAccess.id !== priorVideo.id) ||
      videoAccess.user_id !== orderData.user_id ||
      videoAccess.program_id !== orderData.program_id ||
      videoAccess.order_id !== orderId ||
      videoAccess.is_active !== true
    ) {
      return { success: false, outcome: 'requires_review', error: 'Verifikasi hak akses video gagal setelah konfirmasi.' }
    }

    if (
      typeof videoAccess.tier !== 'string' ||
      (!CANONICAL_VIDEO_TIERS.has(videoAccess.tier) &&
        !(priorVideo !== null && videoAccess.tier === priorVideo.tier && SUPPORTED_PRIOR_VIDEO_TIERS.has(videoAccess.tier)))
    ) {
      return { success: false, outcome: 'requires_review', error: 'Level hak akses video tidak sesuai dengan pesanan.' }
    }

    const currentVideoRank = SAFE_TIER_RANK[videoAccess.tier] || 0
    const minRequiredVideoRank = Math.max(
      SAFE_TIER_RANK[expectedVideoTier] || 0,
      priorVideo?.tier ? SAFE_TIER_RANK[priorVideo.tier] || 0 : 0
    )
    if (currentVideoRank < minRequiredVideoRank) {
      return { success: false, outcome: 'requires_review', error: 'Level hak akses video tidak sesuai dengan pesanan.' }
    }

    if (parsedExpiresAtIso === null) {
      if (videoAccess.expires_at !== null) {
        return {
          success: false,
          outcome: 'requires_review',
          error: 'Masa aktif video tidak dapat diubah menjadi lifetime secara otomatis.',
        }
      }
    } else {
      if (typeof videoAccess.expires_at !== 'string' || videoAccess.expires_at.trim() === '') {
        return { success: false, outcome: 'requires_review', error: 'Masa aktif video tidak sesuai dengan yang diminta.' }
      }
      const dateCheck = parseAndValidateExpiry(videoAccess.expires_at, 0)
      if (!dateCheck.valid || !dateCheck.iso) {
        return { success: false, outcome: 'requires_review', error: 'Format kedaluwarsa video tidak valid setelah konfirmasi.' }
      }
      const videoExpiryMs = new Date(dateCheck.iso).getTime()
      const requestedExpiryMs = new Date(parsedExpiresAtIso).getTime()
      if (isNaN(videoExpiryMs) || videoExpiryMs !== requestedExpiryMs || videoExpiryMs <= Date.now()) {
        return { success: false, outcome: 'requires_review', error: 'Verifikasi kedaluwarsa video gagal setelah konfirmasi.' }
      }
    }

    if (tierType === 'expert' || tierType === 'complete') {
      const enrollmentId = rpcData as string
      const { data: enrollment, error: enrollError } = await sessionClient
        .from('enrollments')
        .select('id, user_id, batch_id, status, tier, enrollment_source, checkout_order_id')
        .eq('id', enrollmentId)
        .maybeSingle()

      if (
        enrollError !== null ||
        !enrollment ||
        typeof enrollment !== 'object' ||
        Array.isArray(enrollment) ||
        enrollment.id !== enrollmentId ||
        enrollment.user_id !== orderData.user_id ||
        enrollment.batch_id !== normalizedBatchId ||
        enrollment.status !== 'aktif'
      ) {
        return { success: false, outcome: 'requires_review', error: 'Verifikasi status pendaftaran kelas live gagal setelah konfirmasi.' }
      }

      if (typeof enrollment.tier !== 'string' || !CANONICAL_ENROLLMENT_TIERS.has(enrollment.tier)) {
        return { success: false, outcome: 'requires_review', error: 'Tier pendaftaran kelas live tidak sesuai setelah konfirmasi.' }
      }

      const currentEnrollRank = SAFE_TIER_RANK[enrollment.tier] || 0
      const minRequiredEnrollRank = Math.max(
        SAFE_TIER_RANK[tierType] || 0,
        priorEnrollment?.tier ? SAFE_TIER_RANK[priorEnrollment.tier] || 0 : 0
      )
      if (currentEnrollRank < minRequiredEnrollRank) {
        return { success: false, outcome: 'requires_review', error: 'Tier pendaftaran kelas live tidak sesuai setelah konfirmasi.' }
      }

      if (priorEnrollment) {
        if (
          enrollment.id !== priorEnrollment.id ||
          enrollment.enrollment_source !== priorEnrollment.enrollment_source ||
          enrollment.checkout_order_id !== priorEnrollment.checkout_order_id
        ) {
          return { success: false, outcome: 'requires_review', error: 'Integritas riwayat pendaftaran kelas live tidak sesuai setelah konfirmasi.' }
        }
      } else {
        if (
          enrollment.enrollment_source !== 'marketing' ||
          enrollment.checkout_order_id !== orderId
        ) {
          return { success: false, outcome: 'requires_review', error: 'Integritas pendaftaran kelas live baru tidak sesuai dengan pesanan.' }
        }
      }

      const { data: buyerProfile, error: profileError } = await sessionClient
        .from('users')
        .select('id, role')
        .eq('id', orderData.user_id)
        .maybeSingle()

      if (
        profileError !== null ||
        !buyerProfile ||
        typeof buyerProfile !== 'object' ||
        Array.isArray(buyerProfile) ||
        buyerProfile.id !== orderData.user_id ||
        !['admin', 'mentor', 'siswa'].includes(buyerProfile.role)
      ) {
        return { success: false, outcome: 'requires_review', error: 'Verifikasi peran pengguna pembeli gagal setelah konfirmasi.' }
      }
    }

    // Conditional 'paid' update: ONLY after verified, via adminClient
    if (targetStatus === 'paid') {
      const adminClient = await createAdminClient()
      const nowIso = new Date().toISOString()
      const { data: paidOrder, error: paidError } = await adminClient
        .from('checkout_orders')
        .update({
          status: 'paid',
          updated_at: nowIso,
        })
        .eq('id', orderId)
        .eq('status', 'confirmed')
        .eq('user_id', orderData.user_id)
        .eq('confirmed_by', verifiedAdminId)
        .eq('access_granted', true)
        .select('id, status, user_id')
        .maybeSingle()

      if (
        paidError !== null ||
        !paidOrder ||
        typeof paidOrder !== 'object' ||
        Array.isArray(paidOrder) ||
        paidOrder.id !== orderId ||
        paidOrder.status !== 'paid' ||
        paidOrder.user_id !== orderData.user_id
      ) {
        return {
          success: false,
          outcome: 'requires_review',
          error: 'Pesanan telah dikonfirmasi namun pembaruan status lunas gagal. Periksa status pesanan secara manual.',
        }
      }
    }

    let revalidationWarning: string | undefined
    try {
      revalidatePath('/admin/marketing/orders')
      revalidatePath('/siswa')
      revalidatePath('/siswa/video')
      revalidatePath('/pembeli/kelas-saya')
    } catch (revalErr) {
      console.warn('revalidatePath warning after confirmed checkout order:', revalErr)
      revalidationWarning = 'Pembaruan tampilan cache gagal; silakan muat ulang halaman.'
    }

    return {
      success: true,
      outcome: 'confirmed',
      orderId,
      status: targetStatus,
      warning: revalidationWarning,
    }
  } catch (err) {
    console.error('confirmCheckoutOrder exception:', err)
    return {
      success: false,
      outcome: mutationMayHaveStarted ? 'requires_review' : 'not_started',
      error: mutationMayHaveStarted
        ? 'Hasil konfirmasi belum dapat dipastikan. Sebagian data mungkin sudah tersimpan; jangan konfirmasi ulang sebelum pemeriksaan.'
        : 'Terjadi kesalahan server saat memproses konfirmasi.',
    }
  }
}

export async function getProgramBatches(marketingProgramId: string) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { data: program, error: programError } = await supabase
      .from('marketing_programs')
      .select('lms_program_id')
      .eq('id', marketingProgramId)
      .single()

    if (programError || !program) {
      return { success: false, error: 'Program marketing tidak ditemukan' }
    }

    if (!program.lms_program_id) {
      return { success: true, lmsProgramId: null, batches: [] }
    }

    const { data: batches, error: batchError } = await supabase
      .from('batches')
      .select('id, name')
      .eq('program_id', program.lms_program_id)
      .order('start_date', { ascending: false })

    if (batchError) {
      return { success: false, error: 'Gagal mengambil batch' }
    }

    return { success: true, lmsProgramId: program.lms_program_id, batches: batches || [] }
  } catch (err) {
    console.error('getProgramBatches exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function getOrderStats() {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) {
      return { pending: 0, confirmed: 0, paid: 0, cancelled: 0, totalRevenue: 0, pageViews: 0, guestViews: 0, loggedInViews: 0 }
    }

    const statuses = ['pending', 'confirmed', 'paid', 'cancelled']
    const results = await Promise.all(
      statuses.map((s) =>
        supabase
          .from('checkout_orders')
          .select('*', { count: 'exact', head: true })
          .eq('status', s)
      )
    )

    const [pending, confirmed, paid, cancelled] = results.map((r) => r.count ?? 0)

    const { data: revenueData } = await supabase
      .from('checkout_orders')
      .select('amount')
      .in('status', ['confirmed', 'paid'])

    const totalRevenue = (revenueData || []).reduce(
      (sum, row) => sum + Number(row.amount),
      0
    )

    // Try fetching page views safely
    let pageViews = 0;
    let guestViews = 0;
    let loggedInViews = 0;
    try {
      // Get guest views (user_id is null) - unique by session_id
      const { data: guestData } = await supabase
        .from('marketing_page_views')
        .select('session_id')
        .is('user_id', null)
        .limit(50000); // allow up to 50k rows for distinct calculation
      
      // Get logged in views (user_id is not null) - unique by user_id
      const { data: loggedInData } = await supabase
        .from('marketing_page_views')
        .select('user_id')
        .not('user_id', 'is', null)
        .limit(50000);

      // Hitung pengunjung unik (Unique Visitors)
      const uniqueGuestSessions = new Set((guestData || []).map(row => row.session_id));
      const uniqueLoggedInUsers = new Set((loggedInData || []).map(row => row.user_id));

      guestViews = uniqueGuestSessions.size;
      loggedInViews = uniqueLoggedInUsers.size;
      pageViews = guestViews + loggedInViews;
    } catch (e) {
      console.log('marketing_page_views table not yet available');
    }

    return { pending, confirmed, paid, cancelled, totalRevenue, pageViews, guestViews, loggedInViews }
  } catch (err) {
    console.error('getOrderStats error:', err)
    return { pending: 0, confirmed: 0, paid: 0, cancelled: 0, totalRevenue: 0, pageViews: 0, guestViews: 0, loggedInViews: 0 }
  }
}

// ================================================================
// VIDEO ACCESS: Grant / Revoke / Read
// ================================================================

export type VideoAccess = {
  id: string
  user_id: string
  program_id: string
  tier: 'junior' | 'expert' | 'complete' | 'bootcamp'
  order_id: string | null
  granted_by: string | null
  granted_at: string
  is_active: boolean
  notes: string | null
  users?: { full_name: string; email: string } | null
}

export async function grantVideoAccess(params: {
  userId: string
  programId: string
  tier: 'junior' | 'expert' | 'complete' | 'bootcamp' | string
  orderId?: string
  notes?: string
  expiresAt?: string
  updateOrderStatusToPaid?: boolean
}) {
  try {
    const authClient = await createClient()
    const auth = await verifyMarketingAdmin(authClient)
    if (!auth.ok) return { success: false, error: auth.error }
    const user = auth.user

    const validTiers = ['junior', 'expert', 'complete', 'bootcamp']
    if (!params.tier || !validTiers.includes(params.tier)) {
      return { success: false, error: 'Tipe tier tidak valid.' }
    }

    const supabase = await createAdminClient()

    const tierForVideo = getVideoTier(params.tier)

    const { error } = await supabase
      .from('video_access')
      .upsert({
        user_id: params.userId,
        program_id: params.programId,
        tier: tierForVideo,
        order_id: params.orderId ?? null,
        granted_by: user?.id ?? null,
        granted_at: new Date().toISOString(),
        is_active: true,
        notes: params.notes ?? null,
        expires_at: params.expiresAt ?? null,
      }, { onConflict: 'user_id,program_id' })

    if (error) {
      console.error('grantVideoAccess error:', error)
      return { success: false, error: error.message }
    }

    // Hanya tandai status order menjadi 'paid' jika secara eksplisit diminta (misal dari manual override)
    if (params.orderId && params.updateOrderStatusToPaid) {
      await supabase
        .from('checkout_orders')
        .update({
          status: 'paid',
          updated_at: new Date().toISOString(),
        })
        .eq('id', params.orderId)
    }

    revalidatePath('/admin/marketing/orders')
    revalidatePath('/siswa')
    revalidatePath('/siswa/video')
    revalidatePath('/pembeli/kelas-saya')
    return { success: true }
  } catch (err) {
    console.error('grantVideoAccess exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function revokeVideoAccess(videoAccessId: string) {
  try {
    const auth = await verifyMarketingAdmin()
    if (!auth.ok) return { success: false, error: auth.error }

    const adminClient = createAdminClient()
    const { data, error } = await adminClient
      .from('video_access')
      .update({ is_active: false })
      .eq('id', videoAccessId)
      .select('id')

    if (error) {
      console.error('revokeVideoAccess error:', error)
      return { success: false, error: error.message }
    }

    if (!data || data.length === 0) {
      return { success: false, error: 'Akses video tidak ditemukan atau tidak berubah.' }
    }

    revalidatePath('/admin/marketing/orders')
    return { success: true }
  } catch (err) {
    console.error('revokeVideoAccess exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function getUserVideoAccess(userId: string): Promise<VideoAccess[]> {
  try {
    const auth = await verifyMarketingAdmin()
    if (!auth.ok) return []

    const adminClient = createAdminClient()
    const { data, error } = await adminClient
      .from('video_access')
      .select('*, users(full_name, email)')
      .eq('user_id', userId)
      .eq('is_active', true)

    if (error) throw error
    return (data || []) as VideoAccess[]
  } catch (err) {
    console.error('getUserVideoAccess error:', err)
    return []
  }
}

export async function getMyVideoAccess(): Promise<VideoAccess[]> {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return []

    const { data, error } = await supabase
      .from('video_access')
      .select('*')
      .eq('user_id', user.id)
      .eq('is_active', true)

    if (error) throw error
    return (data || []) as VideoAccess[]
  } catch (err) {
    console.error('getMyVideoAccess error:', err)
    return []
  }
}

// ================================================================
// PAYMENT ACCOUNTS: Admin Management
// ================================================================

export type PaymentAccount = {
  id: string
  method_type: 'bank_transfer' | 'ewallet'
  provider_name: string
  account_number: string
  account_holder: string
  instructions: string | null
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export async function getAllPaymentAccounts(): Promise<PaymentAccount[]> {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return []

    const { data, error } = await supabase
      .from('payment_accounts')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })

    if (error) throw error
    return (data || []) as PaymentAccount[]
  } catch (err) {
    console.error('getAllPaymentAccounts error:', err)
    return []
  }
}

export async function getActivePaymentAccounts(methodType?: 'bank_transfer' | 'ewallet'): Promise<PaymentAccount[]> {
  try {
    const supabase = await createClient()
    let query = supabase
      .from('payment_accounts')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })

    if (methodType) {
      query = query.eq('method_type', methodType)
    }

    const { data, error } = await query
    if (error) throw error
    return (data || []) as PaymentAccount[]
  } catch (err) {
    console.error('getActivePaymentAccounts error:', err)
    return []
  }
}

// Financial UI needs a checked receipt; the legacy array helper above remains for compatibility.
export async function getCheckoutPaymentAccounts(methodType?: 'bank_transfer' | 'ewallet'): Promise<
  { success: true; accounts: PaymentAccount[] } | { success: false; error: string }
> {
  const unavailable = { success: false as const, error: 'Rekening pembayaran belum dapat diperiksa. Silakan coba lagi nanti.' }
  try {
    if (methodType !== undefined && !['bank_transfer', 'ewallet'].includes(methodType)) return unavailable
    const supabase = await createClient()
    let query = supabase.from('payment_accounts')
      .select('id,method_type,provider_name,account_number,account_holder,instructions,is_active,sort_order,created_at,updated_at')
      .eq('is_active', true).order('sort_order', { ascending: true })
    if (methodType) query = query.eq('method_type', methodType)
    const receipt = await query
    if (!receipt || receipt.error !== null || !Array.isArray(receipt.data)) return unavailable
    const seen = new Set<string>()
    for (const a of receipt.data) {
      if (!a || typeof a.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(a.id)
        || seen.has(a.id.toLowerCase()) || a.is_active !== true || !['bank_transfer', 'ewallet'].includes(a.method_type)
        || (methodType !== undefined && a.method_type !== methodType)
        || !(['provider_name', 'account_number', 'account_holder'] as const).every(k => typeof a[k] === 'string' && a[k].trim())
        || (a.instructions !== null && typeof a.instructions !== 'string')
        || typeof a.sort_order !== 'number' || !Number.isSafeInteger(a.sort_order)
        || !(['created_at', 'updated_at'] as const).every(k => typeof a[k] === 'string' && Number.isFinite(Date.parse(a[k])))) return unavailable
      seen.add(a.id.toLowerCase())
    }
    return { success: true, accounts: receipt.data.map(a => ({ id: a.id.toLowerCase(), method_type: a.method_type, provider_name: a.provider_name,
      account_number: a.account_number, account_holder: a.account_holder, instructions: a.instructions, is_active: true,
      sort_order: a.sort_order, created_at: a.created_at, updated_at: a.updated_at })) }
  } catch {
    return unavailable
  }
}

export async function createPaymentAccount(account: {
  methodType: 'bank_transfer' | 'ewallet'
  providerName: string
  accountNumber: string
  accountHolder: string
  instructions?: string
  sortOrder?: number
}) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }
    const user = auth.user

    const { error } = await supabase
      .from('payment_accounts')
      .insert({
        method_type: account.methodType,
        provider_name: account.providerName,
        account_number: account.accountNumber,
        account_holder: account.accountHolder,
        instructions: account.instructions ?? null,
        sort_order: account.sortOrder ?? 0,
        is_active: true,
        created_by: user?.id ?? null,
      })

    if (error) {
      console.error('createPaymentAccount error:', error)
      return { success: false, error: error.message }
    }

    revalidatePath('/admin/marketing/payment-accounts')
    revalidatePath('/checkout')
    return { success: true }
  } catch (err) {
    console.error('createPaymentAccount exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function updatePaymentAccount(
  accountId: string,
  updates: {
    providerName?: string
    accountNumber?: string
    accountHolder?: string
    instructions?: string
    isActive?: boolean
    sortOrder?: number
  }
) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const updateData: Record<string, unknown> = {}

    if (updates.providerName !== undefined) updateData.provider_name = updates.providerName
    if (updates.accountNumber !== undefined) updateData.account_number = updates.accountNumber
    if (updates.accountHolder !== undefined) updateData.account_holder = updates.accountHolder
    if (updates.instructions !== undefined) updateData.instructions = updates.instructions
    if (updates.isActive !== undefined) updateData.is_active = updates.isActive
    if (updates.sortOrder !== undefined) updateData.sort_order = updates.sortOrder

    const { error } = await supabase
      .from('payment_accounts')
      .update(updateData)
      .eq('id', accountId)

    if (error) {
      console.error('updatePaymentAccount error:', error)
      return { success: false, error: error.message }
    }

    revalidatePath('/admin/marketing/payment-accounts')
    revalidatePath('/checkout')
    return { success: true }
  } catch (err) {
    console.error('updatePaymentAccount exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function deletePaymentAccount(accountId: string) {
  try {
    const supabase = await createClient()
    const auth = await verifyMarketingAdmin(supabase)
    if (!auth.ok) return { success: false, error: auth.error }

    const { error } = await supabase
      .from('payment_accounts')
      .delete()
      .eq('id', accountId)

    if (error) {
      console.error('deletePaymentAccount error:', error)
      return { success: false, error: error.message }
    }

    revalidatePath('/admin/marketing/payment-accounts')
    return { success: true }
  } catch (err) {
    console.error('deletePaymentAccount exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

// ================================================================
// PAYMENT PROOF: Upload & View
// ================================================================

export async function uploadPaymentProof(orderId: string, formData: FormData) {
  try {
    const file = formData.get('file') as File;
    if (!file) return { success: false, error: 'File tidak ditemukan.' }

    const supabase = await createClient()
    const { isStrictUuid } = await import('@/lib/sensitive-read-auth.server')
    const auth = await supabase.auth.getUser()
    const user = auth?.data?.user
    if (!auth || auth.error !== null || !user || !isStrictUuid(user.id)) return { success: false, error: 'Anda harus login.' }

    // Pre-upload lookup: user must own order and status must be pending or rejected
    const { data: existingOrder, error: orderLookupErr } = await supabase
      .from('checkout_orders')
      .select('*')
      .eq('id', orderId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (orderLookupErr !== null || !existingOrder || existingOrder.id !== orderId || existingOrder.user_id !== user.id) {
      return { success: false, error: 'Pesanan tidak ditemukan atau Anda tidak memiliki akses.' }
    }

    if (isCanonicalCheckoutOrder(existingOrder)) {
      return { success: false, error: 'Invoice canonical tidak menerima bukti transfer manual. Periksa pembayaran pada invoice yang sama.' }
    }
    if (existingOrder.status !== 'pending' && existingOrder.status !== 'rejected') {
      return {
        success: false,
        error: `Bukti pembayaran tidak dapat diunggah untuk pesanan berstatus ${existingOrder.status}.`
      }
    }

    const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB limit
    if (file.size > MAX_FILE_SIZE) {
      return { success: false, error: 'Ukuran file maksimal 5MB.' }
    }

    const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'application/pdf']
    if (!file.type || !ALLOWED_MIME_TYPES.includes(file.type)) {
      return { success: false, error: 'Hanya format JPG, PNG, dan PDF yang diperbolehkan.' }
    }

    const fileExt = file.name.split('.').pop()?.toLowerCase()
    if (!fileExt || !['jpg', 'jpeg', 'png', 'pdf'].includes(fileExt)) {
      return { success: false, error: 'Hanya file JPG, PNG, dan PDF yang diperbolehkan.' }
    }

    if (fileExt === 'pdf' && file.type !== 'application/pdf') {
      return { success: false, error: 'Format file PDF tidak sesuai.' }
    }
    if ((fileExt === 'jpg' || fileExt === 'jpeg') && file.type !== 'image/jpeg') {
      return { success: false, error: 'Format file JPG/JPEG tidak sesuai.' }
    }
    if (fileExt === 'png' && file.type !== 'image/png') {
      return { success: false, error: 'Format file PNG tidak sesuai.' }
    }

    const canonicalExt = fileExt === 'jpeg' ? 'jpg' : fileExt
    const fileName = `${user.id}/${orderId}_${Date.now()}.${canonicalExt}`

    const { error: uploadError } = await supabase.storage
      .from('payment-proofs')
      .upload(fileName, file, { upsert: false })

    if (uploadError) {
      console.error('uploadPaymentProof storage error:', uploadError)
      return { success: false, error: uploadError.message }
    }

    // Gunakan admin client untuk bypass RLS pada tabel checkout_orders,
    // batasi status hanya 'pending' atau 'rejected' untuk mencegah reset pesanan yang sudah disetujui
    const adminSupabase = createAdminClient()
    const { data: updatedOrder, error: updateError } = await adminSupabase
      .from('checkout_orders')
      .update({ 
        payment_proof_url: fileName,
        status: 'pending', // Revert ke pending jika sebelumnya ditolak agar muncul kembali di antrean verifikasi admin
        updated_at: new Date().toISOString()
      })
      .eq('id', orderId)
      .eq('user_id', user.id)
      .in('status', ['pending', 'rejected'])
      .select('id, program_name, amount')
      .single()

    if (updateError || !updatedOrder) {
      console.error('uploadPaymentProof update error:', updateError)
      return { success: false, error: updateError?.message || 'Pesanan telah diperbarui atau tidak dalam status yang dapat diunggah.' }
    }

    // Trigger notifikasi otomatis
    try {
      const orderShortId = orderId.slice(0, 8)
      const progName = updatedOrder?.program_name || 'Program'

      // 1. Notifikasi ke pembeli
      await sendInAppNotification({
        userId: user.id,
        title: 'Bukti Pembayaran Diterima',
        message: `Bukti transfer Anda untuk "${progName}" (#${orderShortId}) berhasil diunggah. Tim admin kami sedang memverifikasi pembayaran Anda.`,
        actionUrl: `/pembeli/payment/${orderId}`
      })

      // 2. Notifikasi ke seluruh admin
      await notifyAdmins({
        title: 'Bukti Pembayaran Baru Diunggah',
        message: `Pembeli telah mengunggah bukti transfer untuk pesanan "${progName}" (#${orderShortId}). Segera periksa dan verifikasi pembayaran.`,
        actionUrl: `/admin/marketing/orders`
      })
    } catch (notifErr) {
      console.error('Error triggering notification on uploadPaymentProof:', notifErr)
    }

    revalidatePath('/admin/marketing/orders')
    revalidatePath('/pembeli/payment/' + orderId)
    revalidatePath('/pembeli/kelas-saya')
    revalidatePath('/siswa')
    return { success: true }
  } catch (err) {
    console.error('uploadPaymentProof exception:', err)
    return { success: false, error: 'Terjadi kesalahan server.' }
  }
}

export async function getPaymentProofUrl(path: string): Promise<string | null> {
  try {
    if (!path || typeof path !== 'string') return null

    // 1. Validasi kanonikal object key: tolak whitespace non-kanonikal daripada melakukan trim
    if (path !== path.trim()) return null

    // Tolak path traversal, backslash, URL eksternal, encoded percent, query/hash/colon, dan control characters
    if (
      path.includes('..') ||
      path.includes('\\') ||
      path.startsWith('/') ||
      path.endsWith('/') ||
      path.includes('%') ||
      path.includes('?') ||
      path.includes('#') ||
      path.includes(':') ||
      path.startsWith('http://') ||
      path.startsWith('https://') ||
      path.startsWith('//') ||
      // eslint-disable-next-line no-control-regex -- Deliberately reject ASCII control characters in object keys.
      /[\x00-\x1f\x7f]/.test(path)
    ) {
      return null
    }

    // Format kanonikal bucket object key: <userId>/<orderId>_<timestamp>.<ext>
    const pathParts = path.split('/')
    if (pathParts.length !== 2 || !pathParts[0] || !pathParts[1]) {
      return null
    }

    const [folder, filename] = pathParts

    // 2. Autentikasi sesi
    const supabase = await createClient()
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return null

    // 3. Otorisasi peran via central guard (fail closed on role error)
    const authAdmin = await verifyMarketingAdmin(supabase)
    const isAdmin = authAdmin.ok

    // Order lookup: path harus persis sama dengan payment_proof_url yang tersimpan di DB
    let orderQuery = supabase
      .from('checkout_orders')
      .select('id, user_id, payment_proof_url')
      .eq('payment_proof_url', path)

    if (!isAdmin) {
      orderQuery = orderQuery.eq('user_id', user.id)
    }

    const { data: order, error: orderErr } = await orderQuery.maybeSingle()

    if (orderErr || !order || order.payment_proof_url !== path) {
      return null
    }

    // 4. Validasi integritas folder & berkas terhadap kepemilikan pesanan:
    // Cegah eksploitasi jika pemesan memodifikasi kolom payment_proof_url miliknya
    // ke berkas milik user lain. Folder WAJIB sama dengan order.user_id,
    // dan nama berkas WAJIB berawalan ID pesanan yang bersangkutan (${order.id}_<digits>.<ext>).
    if (folder !== order.user_id) {
      return null
    }

    const expectedFilePattern = new RegExp(`^${order.id}_\\d+\\.(jpg|jpeg|png|pdf)$`, 'i')
    if (!expectedFilePattern.test(filename)) {
      return null
    }

    // Jika bukan admin, pastikan order.user_id juga sama dengan user sesi
    if (!isAdmin && order.user_id !== user.id) {
      return null
    }

    // 5. Buat signed URL menggunakan elevated client setelah otorisasi penuh berhasil
    const adminClient = createAdminClient()
    const { data, error } = await adminClient.storage
      .from('payment-proofs')
      .createSignedUrl(path, 3600)

    if (error || !data?.signedUrl) {
      console.error('getPaymentProofUrl signing error:', error)
      return null
    }
    return data.signedUrl
  } catch (err) {
    console.error('getPaymentProofUrl exception:', err)
    return null
  }
}


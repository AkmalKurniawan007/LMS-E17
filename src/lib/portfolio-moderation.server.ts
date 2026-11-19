import 'server-only'

import { createClient } from '@/utils/supabase/server'
import {
  isStrictUuid,
  normalizePublicPortfolioUsername,
  validateConsentRow,
  type AdminPortfolioModerationState,
  type AdminPortfolioTargetDTO,
  type AdminPortfolioTargetStatusResult,
  type SetAdminPortfolioModerationResult,
} from './portfolio-moderation'

function isCleanSuccessResponse(res: unknown): res is { data: unknown[]; error: null } {
  if (!res || typeof res !== 'object') {
    return false
  }
  const obj = res as Record<string, unknown>
  return obj.error === null && Array.isArray(obj.data)
}

/**
 * Helper to authoritatively verify that the calling session is an authenticated admin.
 *
 * Security & Isolation Guarantees:
 * - Fresh getUser() verification: error must be strictly null, caller ID must be valid strict UUID.
 * - Optional expectedAdminId assertion check: ensures queued actions under Admin A do not run under Admin B.
 * - Authoritative DB query on public.users: checks `role === 'admin'` directly in table (never trusts metadata).
 * - Exact cardinality check (exactly 1 row) and exact row ID match.
 * - Fails closed on any error, anomaly, throw, or non-admin role.
 */
async function verifyStrictAdminSession(
  supabase: any,
  expectedAdminId?: string
): Promise<{ ok: true; callerId: string } | { ok: false; reason: 'unauthenticated' | 'unauthorized' | 'account_mismatch' }> {
  const { data: authData, error: authError } = await supabase.auth.getUser()

  if (authError !== null || !authData?.user) {
    return { ok: false, reason: 'unauthenticated' }
  }

  const callerId = authData.user.id
  if (typeof callerId !== 'string' || !isStrictUuid(callerId)) {
    return { ok: false, reason: 'unauthenticated' }
  }

  if (expectedAdminId !== undefined) {
    if (typeof expectedAdminId !== 'string' || !isStrictUuid(expectedAdminId) || expectedAdminId !== callerId) {
      return { ok: false, reason: 'account_mismatch' }
    }
  }

  const resAdmin = await supabase
    .from('users')
    .select('id, role')
    .eq('id', callerId)
    .limit(2)

  if (!isCleanSuccessResponse(resAdmin)) {
    return { ok: false, reason: 'unauthorized' }
  }

  if (resAdmin.data.length !== 1) {
    return { ok: false, reason: 'unauthorized' }
  }

  const adminRow = resAdmin.data[0] as Record<string, unknown>
  if (!adminRow || typeof adminRow !== 'object' || Array.isArray(adminRow)) {
    return { ok: false, reason: 'unauthorized' }
  }

  if (adminRow.id !== callerId || adminRow.role !== 'admin') {
    return { ok: false, reason: 'unauthorized' }
  }

  return { ok: true, callerId }
}

/**
 * Server-only Data Access Layer for reading target student's portfolio moderation and consent status.
 *
 * Security & Isolation Guarantees:
 * - Session-only client (no createAdminClient, no service_role elevation).
 * - Authoritative admin authorization check BEFORE any target or consent query.
 * - Expected admin account ID assertion protects against cross-admin session leakage.
 * - Target UUID must be valid canonical UUID distinct from actor.
 * - Projections minimal: target users (id, username, portfolio_status) and consents (user_id, owner_opt_in, consented_at, withdrawn_at, consent_version).
 * - Target missing returns clear { state: 'not_found' }.
 * - Missing consent row is legitimate opt-out (ownerOptIn = false).
 * - Distinguishes legacy portfolio_status NULL ('legacy_blocked') from known explicit false ('suspended').
 * - Fails closed on any error+data anomaly, throw, duplicate row, or malformed schema.
 * - Never returns raw database errors, timestamps, versions, contacts, or internal metadata.
 */
export async function getAdminPortfolioTargetStatus(
  targetUserId: unknown,
  expectedAdminId?: unknown
): Promise<AdminPortfolioTargetStatusResult> {
  if (typeof targetUserId !== 'string' || !isStrictUuid(targetUserId)) {
    return { state: 'unavailable' }
  }

  if (expectedAdminId !== undefined && (typeof expectedAdminId !== 'string' || !isStrictUuid(expectedAdminId))) {
    return { state: 'unauthenticated' }
  }

  try {
    const supabase = await createClient()
    const adminCheck = await verifyStrictAdminSession(supabase, expectedAdminId as string | undefined)

    if (!adminCheck.ok) {
      if (adminCheck.reason === 'unauthorized') {
        return { state: 'unauthorized' }
      }
      return { state: 'unauthenticated' }
    }

    const actorId = adminCheck.callerId

    // Step 1: Query exact target student record from public.users
    const resUser = await supabase
      .from('users')
      .select('id, username, portfolio_status')
      .eq('id', targetUserId)
      .limit(2)

    if (!isCleanSuccessResponse(resUser)) {
      return { state: 'unavailable' }
    }

    if (resUser.data.length === 0) {
      return { state: 'not_found' }
    }

    if (resUser.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const userRow = resUser.data[0] as Record<string, unknown>
    if (!userRow || typeof userRow !== 'object' || Array.isArray(userRow)) {
      return { state: 'unavailable' }
    }

    if (!('id' in userRow) || !('username' in userRow) || !('portfolio_status' in userRow)) {
      return { state: 'unavailable' }
    }

    if (userRow.id !== targetUserId) {
      return { state: 'unavailable' }
    }

    let moderationState: AdminPortfolioModerationState
    if (userRow.portfolio_status === true) {
      moderationState = 'allowed'
    } else if (userRow.portfolio_status === false) {
      moderationState = 'suspended'
    } else if (userRow.portfolio_status === null) {
      moderationState = 'legacy_blocked'
    } else {
      return { state: 'unavailable' }
    }

    if (userRow.username !== null && typeof userRow.username !== 'string') {
      return { state: 'unavailable' }
    }

    const canonicalUsername =
      userRow.username === null ? null : normalizePublicPortfolioUsername(userRow.username)

    // Step 2: Query target consent record from public.portfolio_publication_consents
    const resConsent = await supabase
      .from('portfolio_publication_consents')
      .select('user_id, owner_opt_in, consented_at, withdrawn_at, consent_version')
      .eq('user_id', targetUserId)
      .limit(2)

    if (!isCleanSuccessResponse(resConsent)) {
      return { state: 'unavailable' }
    }

    let ownerOptIn = false
    if (resConsent.data.length === 0) {
      ownerOptIn = false
    } else if (resConsent.data.length === 1) {
      const evalResult = validateConsentRow(resConsent.data[0], targetUserId)
      if (evalResult.state === 'active') {
        ownerOptIn = true
      } else if (evalResult.state === 'private') {
        ownerOptIn = false
      } else {
        return { state: 'unavailable' }
      }
    } else {
      return { state: 'unavailable' }
    }

    const dto: AdminPortfolioTargetDTO = {
      actorId,
      userId: targetUserId,
      username: canonicalUsername,
      moderationState,
      ownerOptIn,
    }

    return {
      state: 'success',
      data: dto,
    }
  } catch {
    return { state: 'unavailable' }
  }
}

/**
 * Server-only Data Access Layer for mutating target student's portfolio moderation status.
 *
 * Security & Isolation Guarantees:
 * - Uses session client ONLY (no createAdminClient, no elevation).
 * - Authoritative admin authorization check on caller BEFORE executing RPC.
 * - Runtime validation on all arguments: targetUserId is strict UUID, pSuspended is strict boolean, expectedAdminId is strict UUID.
 * - Calls public.set_portfolio_publication_suspension(p_user_id, p_suspended) exclusively.
 * - Validates receipt from RPC: exact target user_id match, exact suspended match, changed is boolean.
 * - Structured non-array database error with non-empty code/message and data exact null returns generic FAILED.
 * - Error+data anomalies, missing error markers, throws, or malformed receipts return UNCERTAIN.
 * - No automatic mutation retry or fallback writes.
 */
export async function setAdminPortfolioSuspension(
  targetUserId: unknown,
  pSuspended: unknown,
  expectedAdminId: unknown
): Promise<SetAdminPortfolioModerationResult> {
  if (typeof pSuspended !== 'boolean') {
    return {
      success: false,
      error: 'Parameter status moderasi tidak valid.',
      code: 'FAILED',
    }
  }

  if (typeof targetUserId !== 'string' || !isStrictUuid(targetUserId)) {
    return {
      success: false,
      error: 'Identitas target pengguna tidak valid.',
      code: 'FAILED',
    }
  }

  if (typeof expectedAdminId !== 'string' || !isStrictUuid(expectedAdminId)) {
    return {
      success: false,
      error: 'Identitas akun admin tidak valid.',
      code: 'ACCOUNT_MISMATCH',
    }
  }

  try {
    const supabase = await createClient()
    const adminCheck = await verifyStrictAdminSession(supabase, expectedAdminId)

    if (!adminCheck.ok) {
      if (adminCheck.reason === 'unauthenticated') {
        return {
          success: false,
          error: 'Sesi akun admin tidak aktif atau telah kedaluwarsa. Silakan masuk kembali.',
          code: 'UNAUTHENTICATED',
        }
      }
      if (adminCheck.reason === 'account_mismatch') {
        return {
          success: false,
          error: 'Akun admin telah beralih. Operasi dibatalkan demi keamanan.',
          code: 'ACCOUNT_MISMATCH',
        }
      }
      return {
        success: false,
        error: 'Akses ditolak: Operasi ini hanya diizinkan untuk admin.',
        code: 'UNAUTHORIZED',
      }
    }

    let rpcRes: any
    try {
      rpcRes = await supabase.rpc('set_portfolio_publication_suspension', {
        p_user_id: targetUserId,
        p_suspended: pSuspended,
      })
    } catch {
      return {
        success: false,
        error: 'Terjadi gangguan saat memproses pembaruan moderasi. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    if (!rpcRes || typeof rpcRes !== 'object' || Array.isArray(rpcRes) || !('error' in rpcRes) || !('data' in rpcRes)) {
      return {
        success: false,
        error: 'Respons server tidak memenuhi format standar. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    if (rpcRes.error !== null) {
      if (typeof rpcRes.error !== 'object' || Array.isArray(rpcRes.error)) {
        return {
          success: false,
          error: 'Format error server tidak valid. Segarkan status untuk memeriksa kondisi terkini.',
          code: 'UNCERTAIN',
        }
      }

      if (rpcRes.data !== null) {
        return {
          success: false,
          error: 'Respons error server tidak konsisten. Segarkan status untuk memeriksa kondisi terkini.',
          code: 'UNCERTAIN',
        }
      }

      const errObj = rpcRes.error as Record<string, unknown>
      const hasValidCode = typeof errObj.code === 'string' && errObj.code.trim().length > 0
      const hasValidMessage = typeof errObj.message === 'string' && errObj.message.trim().length > 0

      if (!hasValidCode || !hasValidMessage) {
        return {
          success: false,
          error: 'Struktur error server tidak lengkap. Segarkan status untuk memeriksa kondisi terkini.',
          code: 'UNCERTAIN',
        }
      }

      if (errObj.code === 'P0002') {
        return {
          success: false,
          error: 'Pengguna target tidak ditemukan dalam sistem.',
          code: 'NOT_FOUND',
        }
      }

      if (errObj.code === '42501') {
        return {
          success: false,
          error: 'Akses ditolak: Hanya admin yang boleh mengatur penangguhan portofolio.',
          code: 'UNAUTHORIZED',
        }
      }

      return {
        success: false,
        error: 'Gagal memperbarui status moderasi portofolio. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'FAILED',
      }
    }

    const receipt = rpcRes.data
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
      return {
        success: false,
        error: 'Tanda terima pembaruan moderasi tidak valid. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    if (
      receipt.user_id !== targetUserId ||
      receipt.suspended !== pSuspended ||
      typeof receipt.changed !== 'boolean'
    ) {
      return {
        success: false,
        error: 'Tanda terima pembaruan moderasi tidak terverifikasi. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    return {
      success: true,
      receipt: {
        userId: targetUserId,
        suspended: pSuspended,
        changed: receipt.changed,
      },
    }
  } catch {
    return {
      success: false,
      error: 'Terjadi kegagalan sistem saat memproses pembaruan. Segarkan status untuk memeriksa kondisi terkini.',
      code: 'UNCERTAIN',
    }
  }
}

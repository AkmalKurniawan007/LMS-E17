import 'server-only'

import { createClient } from '@/utils/supabase/server'
import {
  isStrictUuid,
  normalizePublicPortfolioUsername,
  validateConsentRow,
  type OwnerPortfolioPublicationStatusDTO,
  type OwnerPortfolioPublicationStatusResult,
  type SetOwnerPortfolioPublicationResult,
} from './portfolio-publication'

function isCleanSuccessResponse(res: unknown): res is { data: unknown[]; error: null } {
  if (!res || typeof res !== 'object') {
    return false
  }
  const obj = res as Record<string, unknown>
  return obj.error === null && Array.isArray(obj.data)
}

/**
 * Server-only Data Access Layer for reading owner portfolio publication status.
 *
 * Security & Isolation Guarantees:
 * - Uses session client ONLY (no createAdminClient, no service_role elevation).
 * - Independent session authentication with strict error === null and valid UUID.
 * - Optional expectedUserId assertion protects against cross-account leakage.
 * - Minimal projections on users (id, username, portfolio_status) and consents.
 * - Strict cardinality: exactly 1 row from users; 0 or 1 row from consents.
 * - Missing consent row is treated as legitimate opt-out (ownerOptIn = false), never error.
 * - Fails closed on any error, throw, duplicate, or malformed record.
 * - Never returns raw database errors, timestamps, versions, or private contact fields.
 */
export async function getMyPortfolioPublicationStatus(
  expectedUserId?: string
): Promise<OwnerPortfolioPublicationStatusResult> {
  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError !== null || !authData?.user) {
      return { state: 'unauthenticated' }
    }

    const callerId = authData.user.id
    if (typeof callerId !== 'string' || !isStrictUuid(callerId)) {
      return { state: 'unauthenticated' }
    }

    if (expectedUserId !== undefined) {
      if (typeof expectedUserId !== 'string' || expectedUserId !== callerId) {
        return { state: 'unauthenticated' }
      }
    }

    // Step 1: Query exact caller record from public.users
    const resUser = await supabase
      .from('users')
      .select('id, username, portfolio_status')
      .eq('id', callerId)
      .limit(2)

    if (!isCleanSuccessResponse(resUser)) {
      return { state: 'unavailable' }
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

    if (userRow.id !== callerId) {
      return { state: 'unavailable' }
    }

    let moderationAllowed = false
    if (userRow.portfolio_status === true) {
      moderationAllowed = true
    } else if (userRow.portfolio_status === false || userRow.portfolio_status === null) {
      moderationAllowed = false
    } else {
      // Non-boolean and non-null (e.g. malformed type) fails closed
      return { state: 'unavailable' }
    }

    // Username schema integrity: strictly null or string; malformed types fail closed
    if (userRow.username !== null && typeof userRow.username !== 'string') {
      return { state: 'unavailable' }
    }

    const canonicalUsername =
      userRow.username === null ? null : normalizePublicPortfolioUsername(userRow.username)

    // Step 2: Query own consent record from public.portfolio_publication_consents
    const resConsent = await supabase
      .from('portfolio_publication_consents')
      .select('user_id, owner_opt_in, consented_at, withdrawn_at, consent_version')
      .eq('user_id', callerId)
      .limit(2)

    if (!isCleanSuccessResponse(resConsent)) {
      return { state: 'unavailable' }
    }

    let ownerOptIn = false
    if (resConsent.data.length === 0) {
      // Missing consent record is legitimate opt-out (not consented yet)
      ownerOptIn = false
    } else if (resConsent.data.length === 1) {
      const evalResult = validateConsentRow(resConsent.data[0], callerId)
      if (evalResult.state === 'active') {
        ownerOptIn = true
      } else if (evalResult.state === 'private') {
        ownerOptIn = false
      } else {
        return { state: 'unavailable' }
      }
    } else {
      // Duplicate rows violation fails closed
      return { state: 'unavailable' }
    }

    const dto: OwnerPortfolioPublicationStatusDTO = {
      userId: callerId,
      username: canonicalUsername,
      ownerOptIn,
      moderationAllowed,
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
 * Server-only Data Access Layer for mutating owner portfolio publication consent.
 *
 * Security & Isolation Guarantees:
 * - Uses session client ONLY to invoke self RPC public.set_my_portfolio_publication_opt_in.
 * - Runtime type checks ensure pOwnerOptIn is strictly boolean and expectedUserId is valid strict UUID.
 * - Expected account ID is an assertion ONLY; authenticated caller ID is compared fresh before RPC.
 * - Never passes user ID to SQL (RPC extracts caller internal identity from auth.uid()).
 * - Strict receipt validation (user_id match, owner_opt_in match, changed boolean).
 * - Fails closed with UNCERTAIN on malformed receipts, throws, or error+data anomaly.
 * - No automatic mutation retry or fallback writes.
 */
export async function setMyPortfolioPublicationOptIn(
  pOwnerOptIn: unknown,
  expectedUserId: unknown
): Promise<SetOwnerPortfolioPublicationResult> {
  if (typeof pOwnerOptIn !== 'boolean') {
    return {
      success: false,
      error: 'Parameter pilihan publikasi tidak valid.',
      code: 'FAILED',
    }
  }

  if (typeof expectedUserId !== 'string' || !isStrictUuid(expectedUserId)) {
    return {
      success: false,
      error: 'Identitas akun tidak valid.',
      code: 'ACCOUNT_MISMATCH',
    }
  }

  try {
    const supabase = await createClient()
    const { data: authData, error: authError } = await supabase.auth.getUser()

    if (authError !== null || !authData?.user) {
      return {
        success: false,
        error: 'Sesi akun tidak aktif atau telah kedaluwarsa. Silakan masuk kembali.',
        code: 'UNAUTHENTICATED',
      }
    }

    const callerId = authData.user.id
    if (typeof callerId !== 'string' || !isStrictUuid(callerId)) {
      return {
        success: false,
        error: 'Sesi akun tidak valid.',
        code: 'UNAUTHENTICATED',
      }
    }

    // Cross-account assertion check: ensure queued action for Account A does not mutate Account B
    if (callerId !== expectedUserId) {
      return {
        success: false,
        error: 'Akun telah beralih. Operasi dibatalkan demi keamanan.',
        code: 'ACCOUNT_MISMATCH',
      }
    }

    let rpcRes: any
    try {
      rpcRes = await supabase.rpc('set_my_portfolio_publication_opt_in', {
        p_owner_opt_in: pOwnerOptIn,
      })
    } catch {
      return {
        success: false,
        error: 'Terjadi gangguan saat memproses pembaruan. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    // Explicit robust response object/schema classification
    if (!rpcRes || typeof rpcRes !== 'object' || Array.isArray(rpcRes) || !('error' in rpcRes) || !('data' in rpcRes)) {
      return {
        success: false,
        error: 'Respons server tidak memenuhi format standar. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    // Case 1: Error response from RPC
    if (rpcRes.error !== null) {
      // Must not be array, must be object
      if (typeof rpcRes.error !== 'object' || Array.isArray(rpcRes.error)) {
        return {
          success: false,
          error: 'Format error server tidak valid. Segarkan status untuk memeriksa kondisi terkini.',
          code: 'UNCERTAIN',
        }
      }

      // data must be exactly null on error (data undefined or non-null is malformed/anomaly)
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

      // Empty object {}, missing code, missing message, or non-string code/message is malformed
      if (!hasValidCode || !hasValidMessage) {
        return {
          success: false,
          error: 'Struktur error server tidak lengkap. Segarkan status untuk memeriksa kondisi terkini.',
          code: 'UNCERTAIN',
        }
      }

      // Valid structured database error: return generic failure without guessing moderation or echoing raw messages
      return {
        success: false,
        error: 'Gagal memperbarui status publikasi portofolio. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'FAILED',
      }
    }

    // Case 2: Success response from RPC (error === null)
    const receipt = rpcRes.data
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
      return {
        success: false,
        error: 'Tanda terima pembaruan tidak valid. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    if (
      receipt.user_id !== callerId ||
      receipt.owner_opt_in !== pOwnerOptIn ||
      typeof receipt.changed !== 'boolean'
    ) {
      return {
        success: false,
        error: 'Tanda terima pembaruan tidak terverifikasi. Segarkan status untuk memeriksa kondisi terkini.',
        code: 'UNCERTAIN',
      }
    }

    return {
      success: true,
      receipt: {
        userId: callerId,
        ownerOptIn: pOwnerOptIn,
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

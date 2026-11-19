import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import {
  normalizePublicCertificateToken,
  parseAndValidateIssuedAt,
  isStrictUuid,
  isNonBlankBoundedScalar,
  type PublicCertificateDTO,
  type PublicCertificateLookupResult,
} from './public-certificate'

function isCleanSuccessResponse(res: unknown): res is { data: unknown[]; error: null } {
  if (!res || typeof res !== 'object') {
    return false
  }
  const obj = res as Record<string, unknown>
  return obj.error === null && Array.isArray(obj.data)
}

interface ValidatedCertificateRow {
  id: string
  enrollment_id: string
  verification_code: string
  certificate_number: string
  issued_at: string | null
  status: 'valid' | 'revoked'
}

function validateCertificateRow(
  rawRow: unknown,
  expectedNamespace: 'verification_code' | 'certificate_number',
  expectedToken: string
): { valid: true; row: ValidatedCertificateRow } | { valid: false } {
  if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
    return { valid: false }
  }
  const row = rawRow as Record<string, unknown>

  // Required properties must exist on the row object
  if (
    !('id' in row) ||
    !('enrollment_id' in row) ||
    !('verification_code' in row) ||
    !('certificate_number' in row) ||
    !('issued_at' in row) ||
    !('status' in row)
  ) {
    return { valid: false }
  }

  // Strict UUID validation without trimming or whitespace acceptance
  if (!isStrictUuid(row.id) || !isStrictUuid(row.enrollment_id)) {
    return { valid: false }
  }

  // Non-blank, bounded scalar strings with no ASCII control characters
  if (
    !isNonBlankBoundedScalar(row.verification_code, 200) ||
    !isNonBlankBoundedScalar(row.certificate_number, 200)
  ) {
    return { valid: false }
  }

  // Exact namespace filter match
  if (expectedNamespace === 'verification_code' && row.verification_code !== expectedToken) {
    return { valid: false }
  }
  if (expectedNamespace === 'certificate_number' && row.certificate_number !== expectedToken) {
    return { valid: false }
  }

  // Strict status
  if (row.status !== 'valid' && row.status !== 'revoked') {
    return { valid: false }
  }

  // Strict calendar and timezone validation of issued_at
  const dateCheck = parseAndValidateIssuedAt(row.issued_at)
  if (!dateCheck.valid) {
    return { valid: false }
  }

  return {
    valid: true,
    row: {
      id: row.id,
      enrollment_id: row.enrollment_id,
      verification_code: row.verification_code,
      certificate_number: row.certificate_number,
      issued_at: dateCheck.value,
      status: row.status,
    },
  }
}

/**
 * Server-only Data Access Layer for public certificate verification.
 * Strictly bounded:
 * 1. Validates and normalizes input token BEFORE any elevated client instantiation.
 * 2. Uses existing createAdminClient intentionally for narrowly approved exact lookup.
 * 3. Bounded queries with explicit projection, exact .eq() matches, limit(2).
 * 4. Fails closed on any error, throw, ambiguity, mismatch, or duplicate records.
 * 5. Returns only the exact 6-field minimal public DTO.
 */
export async function getPublicCertificate(rawToken: unknown): Promise<PublicCertificateLookupResult> {
  const token = normalizePublicCertificateToken(rawToken)
  if (!token) {
    return { state: 'not_found' }
  }

  try {
    let admin
    try {
      admin = createAdminClient()
    } catch {
      return { state: 'unavailable' }
    }

    if (!admin) {
      return { state: 'unavailable' }
    }

    // Step 1: Query certificates in both verification_code and certificate_number namespaces
    const [resCode, resNumber] = await Promise.all([
      admin
        .from('certificates')
        .select('id, enrollment_id, verification_code, certificate_number, issued_at, status')
        .eq('verification_code', token)
        .limit(2),
      admin
        .from('certificates')
        .select('id, enrollment_id, verification_code, certificate_number, issued_at, status')
        .eq('certificate_number', token)
        .limit(2),
    ])

    // Discard all on query error, error+data, non-null error marker, or non-array data
    if (!isCleanSuccessResponse(resCode) || !isCleanSuccessResponse(resNumber)) {
      return { state: 'unavailable' }
    }

    // Duplicate rows in either source invalid even if same ID
    if (resCode.data.length > 1 || resNumber.data.length > 1) {
      return { state: 'unavailable' }
    }

    // Missing from both clean responses => not_found
    if (resCode.data.length === 0 && resNumber.data.length === 0) {
      return { state: 'not_found' }
    }

    // Step 2: Validate each non-empty certificate row independently BEFORE merging or comparison
    let vCode: { valid: true; row: ValidatedCertificateRow } | null = null
    if (resCode.data.length === 1) {
      const validated = validateCertificateRow(resCode.data[0], 'verification_code', token)
      if (!validated.valid) {
        return { state: 'unavailable' }
      }
      vCode = validated
    }

    let vNumber: { valid: true; row: ValidatedCertificateRow } | null = null
    if (resNumber.data.length === 1) {
      const validated = validateCertificateRow(resNumber.data[0], 'certificate_number', token)
      if (!validated.valid) {
        return { state: 'unavailable' }
      }
      vNumber = validated
    }

    let selectedCert: ValidatedCertificateRow
    if (vCode && vNumber) {
      // Both namespaces found a certificate: must be the exact same certificate
      if (vCode.row.id !== vNumber.row.id) {
        return { state: 'unavailable' }
      }

      // All attributes must agree, including normalized timestamps
      if (
        vCode.row.enrollment_id !== vNumber.row.enrollment_id ||
        vCode.row.verification_code !== vNumber.row.verification_code ||
        vCode.row.certificate_number !== vNumber.row.certificate_number ||
        vCode.row.status !== vNumber.row.status ||
        vCode.row.issued_at !== vNumber.row.issued_at
      ) {
        return { state: 'unavailable' }
      }

      selectedCert = vCode.row
    } else if (vCode) {
      selectedCert = vCode.row
    } else if (vNumber) {
      selectedCert = vNumber.row
    } else {
      return { state: 'unavailable' }
    }

    // Step 3: Read exact linked enrollment
    const resEnrollment = await admin
      .from('enrollments')
      .select('id, user_id, batch_id')
      .eq('id', selectedCert.enrollment_id)
      .limit(2)

    if (!isCleanSuccessResponse(resEnrollment) || resEnrollment.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const enrollmentRow = resEnrollment.data[0] as Record<string, unknown>
    if (
      !enrollmentRow ||
      typeof enrollmentRow !== 'object' ||
      Array.isArray(enrollmentRow) ||
      !('id' in enrollmentRow) ||
      !('user_id' in enrollmentRow) ||
      !('batch_id' in enrollmentRow) ||
      typeof enrollmentRow.id !== 'string' ||
      enrollmentRow.id !== selectedCert.enrollment_id ||
      !isStrictUuid(enrollmentRow.user_id) ||
      !isStrictUuid(enrollmentRow.batch_id)
    ) {
      return { state: 'unavailable' }
    }

    // Step 4: Read exact linked user (student)
    const resUser = await admin
      .from('users')
      .select('id, full_name')
      .eq('id', enrollmentRow.user_id)
      .limit(2)

    if (!isCleanSuccessResponse(resUser) || resUser.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const userRow = resUser.data[0] as Record<string, unknown>
    if (
      !userRow ||
      typeof userRow !== 'object' ||
      Array.isArray(userRow) ||
      !('id' in userRow) ||
      !('full_name' in userRow) ||
      typeof userRow.id !== 'string' ||
      userRow.id !== enrollmentRow.user_id ||
      !isNonBlankBoundedScalar(userRow.full_name, 200)
    ) {
      return { state: 'unavailable' }
    }

    // Step 5: Read exact linked batch
    const resBatch = await admin
      .from('batches')
      .select('id, name, program_id')
      .eq('id', enrollmentRow.batch_id)
      .limit(2)

    if (!isCleanSuccessResponse(resBatch) || resBatch.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const batchRow = resBatch.data[0] as Record<string, unknown>
    if (
      !batchRow ||
      typeof batchRow !== 'object' ||
      Array.isArray(batchRow) ||
      !('id' in batchRow) ||
      !('name' in batchRow) ||
      !('program_id' in batchRow) ||
      typeof batchRow.id !== 'string' ||
      batchRow.id !== enrollmentRow.batch_id ||
      !isNonBlankBoundedScalar(batchRow.name, 200) ||
      !isStrictUuid(batchRow.program_id)
    ) {
      return { state: 'unavailable' }
    }

    // Step 6: Read exact linked program
    const resProgram = await admin
      .from('programs')
      .select('id, name')
      .eq('id', batchRow.program_id)
      .limit(2)

    if (!isCleanSuccessResponse(resProgram) || resProgram.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const programRow = resProgram.data[0] as Record<string, unknown>
    if (
      !programRow ||
      typeof programRow !== 'object' ||
      Array.isArray(programRow) ||
      !('id' in programRow) ||
      !('name' in programRow) ||
      typeof programRow.id !== 'string' ||
      programRow.id !== batchRow.program_id ||
      !isNonBlankBoundedScalar(programRow.name, 200)
    ) {
      return { state: 'unavailable' }
    }

    // Construct minimal public DTO with exactly 6 fields
    const dto: PublicCertificateDTO = {
      recipientName: userRow.full_name.trim(),
      certificateNumber: selectedCert.certificate_number.trim(),
      programName: programRow.name.trim(),
      batchName: batchRow.name.trim(),
      issuedAt: selectedCert.issued_at,
      status: selectedCert.status,
    }

    return { state: 'found', data: dto }
  } catch {
    // Fail closed on any unhandled exception without leaking internal error details
    return { state: 'unavailable' }
  }
}

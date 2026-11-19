import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import {
  normalizePublicPortfolioUsername,
  validatePortfolioFullName,
  validatePortfolioTagline,
  validatePortfolioBio,
  validateConsentRow,
  sortPortfolioCertificates,
  isStrictUuid,
  isNonBlankBoundedScalar,
  isExactPublicCertificateNumber,
  parseAndValidateIssuedAt,
  MAX_PORTFOLIO_RELATIONS_CAP,
  PORTFOLIO_RELATIONS_QUERY_LIMIT,
  type PublicPortfolioLookupResult,
  type PublicPortfolioCertificateDTO,
} from './public-portfolio'

function isCleanSuccessResponse(res: unknown): res is { data: unknown[]; error: null } {
  if (!res || typeof res !== 'object') {
    return false
  }
  const obj = res as Record<string, unknown>
  return obj.error === null && Array.isArray(obj.data)
}

interface ValidatedEnrollment {
  id: string
  user_id: string
  batch_id: string
}

interface ValidatedCertRow {
  id: string
  enrollment_id: string
  certificate_number: string
  issued_at: string | null
  status: 'valid'
}

interface ValidatedBatch {
  id: string
  name: string
  program_id: string
}

interface ValidatedProgram {
  id: string
  name: string
}

/**
 * Server-only Data Access Layer for public portfolio minimal reader.
 * Bounded, multi-gate query sequence:
 * 1. Early token normalization BEFORE any elevated admin client instantiation.
 * 2. Gate 1 (Initial User): exact users by username (id, username, portfolio_status) limit 2.
 * 3. Gate 2 (Initial Consent): linked consent by validated user_id limit 2.
 * 4. Step 3 (Profile): users by id (id, username, portfolio_status, full_name, tagline, bio) limit 2.
 * 5. Step 4 (Enrollments): enrollments by user_id limit 101, hard cap 100.
 * 6. Step 5 (Certificates): valid certs by validated enrollment IDs limit 101, hard cap 100.
 * 7. Step 6 (Batches & Programs): cert-bearing batches and referenced programs limit 101, hard cap 100.
 * 8. Gate 3 (Final Recheck Gate): fresh queries for user moderation and owner consent after relations.
 *
 * Fails closed on any ambiguity, throw, error, mismatch, duplicate, or malformed record.
 * Never leaks database errors, user IDs, or raw private profile fields.
 */
export async function getPublicPortfolio(rawUsername: unknown): Promise<PublicPortfolioLookupResult> {
  const username = normalizePublicPortfolioUsername(rawUsername)
  if (!username) {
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

    // Step 1: Initial query users by exact username (minimal projection id, username, portfolio_status)
    const resInitialUser = await admin
      .from('users')
      .select('id, username, portfolio_status')
      .eq('username', username)
      .limit(2)

    if (!isCleanSuccessResponse(resInitialUser)) {
      return { state: 'unavailable' }
    }

    if (resInitialUser.data.length === 0) {
      return { state: 'not_found' }
    }

    if (resInitialUser.data.length > 1) {
      return { state: 'unavailable' }
    }

    const userInitial = resInitialUser.data[0] as Record<string, unknown>
    if (!userInitial || typeof userInitial !== 'object' || Array.isArray(userInitial)) {
      return { state: 'unavailable' }
    }

    if (
      !('id' in userInitial) ||
      !('username' in userInitial) ||
      !('portfolio_status' in userInitial)
    ) {
      return { state: 'unavailable' }
    }

    if (!isStrictUuid(userInitial.id) || userInitial.username !== username) {
      return { state: 'unavailable' }
    }

    // Admin moderation gate: true eligible, false/null private (not_found), undefined/other malformed (unavailable)
    if (userInitial.portfolio_status === true) {
      // eligible, proceed
    } else if (userInitial.portfolio_status === false || userInitial.portfolio_status === null) {
      // false or null => private / suspended / unapproved (indistinguishable generic not_found)
      return { state: 'not_found' }
    } else {
      // undefined, string, number, object, etc. => malformed schema
      return { state: 'unavailable' }
    }

    const validatedUserId = userInitial.id

    // Step 2: Linked owner publication consent by validated user_id limit 2
    const resConsent = await admin
      .from('portfolio_publication_consents')
      .select('user_id, owner_opt_in, consented_at, withdrawn_at, consent_version')
      .eq('user_id', validatedUserId)
      .limit(2)

    if (!isCleanSuccessResponse(resConsent)) {
      return { state: 'unavailable' }
    }

    if (resConsent.data.length === 0) {
      return { state: 'not_found' }
    }

    if (resConsent.data.length > 1) {
      return { state: 'unavailable' }
    }

    const consentEval = validateConsentRow(resConsent.data[0], validatedUserId)
    if (consentEval.state === 'private') {
      return { state: 'not_found' }
    }
    if (consentEval.state !== 'active') {
      return { state: 'unavailable' }
    }

    // Step 3: AFTER gate, read user profile fields by validated id
    const resProfile = await admin
      .from('users')
      .select('id, username, portfolio_status, full_name, tagline, bio')
      .eq('id', validatedUserId)
      .limit(2)

    if (!isCleanSuccessResponse(resProfile) || resProfile.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const profileRow = resProfile.data[0] as Record<string, unknown>
    if (!profileRow || typeof profileRow !== 'object' || Array.isArray(profileRow)) {
      return { state: 'unavailable' }
    }

    if (
      !('id' in profileRow) ||
      !('username' in profileRow) ||
      !('portfolio_status' in profileRow) ||
      !('full_name' in profileRow) ||
      !('tagline' in profileRow) ||
      !('bio' in profileRow)
    ) {
      return { state: 'unavailable' }
    }

    if (profileRow.id !== validatedUserId || profileRow.username !== username) {
      return { state: 'unavailable' }
    }

    if (profileRow.portfolio_status === true) {
      // eligible, proceed
    } else if (profileRow.portfolio_status === false || profileRow.portfolio_status === null) {
      return { state: 'not_found' }
    } else {
      return { state: 'unavailable' }
    }

    if (profileRow.tagline === undefined || profileRow.bio === undefined) {
      return { state: 'unavailable' }
    }

    const nameCheck = validatePortfolioFullName(profileRow.full_name)
    if (!nameCheck.valid || nameCheck.value === null) {
      return { state: 'unavailable' }
    }

    const taglineCheck = validatePortfolioTagline(profileRow.tagline)
    if (!taglineCheck.valid) {
      return { state: 'unavailable' }
    }

    const bioCheck = validatePortfolioBio(profileRow.bio)
    if (!bioCheck.valid) {
      return { state: 'unavailable' }
    }

    // Step 4: Bounded linked enrollment list by user_id (limit 101, hard cap 100)
    const resEnrollments = await admin
      .from('enrollments')
      .select('id, user_id, batch_id')
      .eq('user_id', validatedUserId)
      .limit(PORTFOLIO_RELATIONS_QUERY_LIMIT)

    if (!isCleanSuccessResponse(resEnrollments)) {
      return { state: 'unavailable' }
    }

    if (resEnrollments.data.length > MAX_PORTFOLIO_RELATIONS_CAP) {
      // Hard cap exceeded: fail closed with unavailable rather than silently truncate
      return { state: 'unavailable' }
    }

    const validatedEnrollments: ValidatedEnrollment[] = []
    const seenEnrollmentIds = new Set<string>()

    for (const rawEnrollment of resEnrollments.data) {
      if (!rawEnrollment || typeof rawEnrollment !== 'object' || Array.isArray(rawEnrollment)) {
        return { state: 'unavailable' }
      }
      const e = rawEnrollment as Record<string, unknown>
      if (!('id' in e) || !('user_id' in e) || !('batch_id' in e)) {
        return { state: 'unavailable' }
      }
      if (
        !isStrictUuid(e.id) ||
        e.user_id !== validatedUserId ||
        !isStrictUuid(e.batch_id) ||
        seenEnrollmentIds.has(e.id)
      ) {
        return { state: 'unavailable' }
      }
      seenEnrollmentIds.add(e.id)
      validatedEnrollments.push({
        id: e.id,
        user_id: e.user_id,
        batch_id: e.batch_id,
      })
    }

    // Step 5: Fetch certs ONLY attached to validated enrollment IDs (.eq('status', 'valid'))
    let validatedCerts: ValidatedCertRow[] = []
    if (validatedEnrollments.length > 0) {
      const enrollmentIds = validatedEnrollments.map((e) => e.id)
      const resCerts = await admin
        .from('certificates')
        .select('id, enrollment_id, certificate_number, issued_at, status')
        .in('enrollment_id', enrollmentIds)
        .eq('status', 'valid')
        .limit(PORTFOLIO_RELATIONS_QUERY_LIMIT)

      if (!isCleanSuccessResponse(resCerts)) {
        return { state: 'unavailable' }
      }

      if (resCerts.data.length > MAX_PORTFOLIO_RELATIONS_CAP) {
        return { state: 'unavailable' }
      }

      const seenCertIds = new Set<string>()
      const seenCertNumbers = new Set<string>()

      for (const rawCert of resCerts.data) {
        if (!rawCert || typeof rawCert !== 'object' || Array.isArray(rawCert)) {
          return { state: 'unavailable' }
        }
        const c = rawCert as Record<string, unknown>
        if (
          !('id' in c) ||
          !('enrollment_id' in c) ||
          !('certificate_number' in c) ||
          !('issued_at' in c) ||
          !('status' in c)
        ) {
          return { state: 'unavailable' }
        }

        if (
          !isStrictUuid(c.id) ||
          !isStrictUuid(c.enrollment_id) ||
          !seenEnrollmentIds.has(c.enrollment_id) ||
          c.status !== 'valid' ||
          seenCertIds.has(c.id)
        ) {
          return { state: 'unavailable' }
        }

        if (!isExactPublicCertificateNumber(c.certificate_number)) {
          return { state: 'unavailable' }
        }
        const validNum = c.certificate_number
        if (seenCertNumbers.has(validNum)) {
          return { state: 'unavailable' }
        }

        const dateCheck = parseAndValidateIssuedAt(c.issued_at)
        if (!dateCheck.valid) {
          return { state: 'unavailable' }
        }

        seenCertIds.add(c.id)
        seenCertNumbers.add(validNum)
        validatedCerts.push({
          id: c.id,
          enrollment_id: c.enrollment_id,
          certificate_number: validNum,
          issued_at: dateCheck.value,
          status: 'valid',
        })
      }
    }

    // Step 6: Fetch referenced batches & programs ONLY for cert-bearing enrollments
    const validatedBatchesMap = new Map<string, ValidatedBatch>()
    const validatedProgramsMap = new Map<string, ValidatedProgram>()

    if (validatedCerts.length > 0) {
      // Find batch IDs corresponding to cert-bearing enrollments
      const certBearingEnrollmentMap = new Map<string, ValidatedEnrollment>()
      for (const e of validatedEnrollments) {
        certBearingEnrollmentMap.set(e.id, e)
      }

      const uniqueBatchIdsSet = new Set<string>()
      for (const cert of validatedCerts) {
        const enr = certBearingEnrollmentMap.get(cert.enrollment_id)
        if (!enr) {
          return { state: 'unavailable' }
        }
        uniqueBatchIdsSet.add(enr.batch_id)
      }

      const uniqueBatchIds = Array.from(uniqueBatchIdsSet)
      if (uniqueBatchIds.length > MAX_PORTFOLIO_RELATIONS_CAP) {
        return { state: 'unavailable' }
      }

      // Query batches
      const resBatches = await admin
        .from('batches')
        .select('id, name, program_id')
        .in('id', uniqueBatchIds)
        .limit(PORTFOLIO_RELATIONS_QUERY_LIMIT)

      if (!isCleanSuccessResponse(resBatches)) {
        return { state: 'unavailable' }
      }

      if (
        resBatches.data.length > MAX_PORTFOLIO_RELATIONS_CAP ||
        resBatches.data.length !== uniqueBatchIds.length
      ) {
        return { state: 'unavailable' }
      }

      const uniqueProgramIdsSet = new Set<string>()
      for (const rawBatch of resBatches.data) {
        if (!rawBatch || typeof rawBatch !== 'object' || Array.isArray(rawBatch)) {
          return { state: 'unavailable' }
        }
        const b = rawBatch as Record<string, unknown>
        if (!('id' in b) || !('name' in b) || !('program_id' in b)) {
          return { state: 'unavailable' }
        }
        if (
          !isStrictUuid(b.id) ||
          !isStrictUuid(b.program_id) ||
          !uniqueBatchIdsSet.has(b.id) ||
          validatedBatchesMap.has(b.id) ||
          !isNonBlankBoundedScalar(b.name, 200)
        ) {
          return { state: 'unavailable' }
        }
        validatedBatchesMap.set(b.id, {
          id: b.id,
          name: b.name,
          program_id: b.program_id,
        })
        uniqueProgramIdsSet.add(b.program_id)
      }

      // Query programs
      const uniqueProgramIds = Array.from(uniqueProgramIdsSet)
      if (uniqueProgramIds.length > MAX_PORTFOLIO_RELATIONS_CAP) {
        return { state: 'unavailable' }
      }

      const resPrograms = await admin
        .from('programs')
        .select('id, name')
        .in('id', uniqueProgramIds)
        .limit(PORTFOLIO_RELATIONS_QUERY_LIMIT)

      if (!isCleanSuccessResponse(resPrograms)) {
        return { state: 'unavailable' }
      }

      if (
        resPrograms.data.length > MAX_PORTFOLIO_RELATIONS_CAP ||
        resPrograms.data.length !== uniqueProgramIds.length
      ) {
        return { state: 'unavailable' }
      }

      for (const rawProgram of resPrograms.data) {
        if (!rawProgram || typeof rawProgram !== 'object' || Array.isArray(rawProgram)) {
          return { state: 'unavailable' }
        }
        const p = rawProgram as Record<string, unknown>
        if (!('id' in p) || !('name' in p)) {
          return { state: 'unavailable' }
        }
        if (
          !isStrictUuid(p.id) ||
          !uniqueProgramIdsSet.has(p.id) ||
          validatedProgramsMap.has(p.id) ||
          !isNonBlankBoundedScalar(p.name, 200)
        ) {
          return { state: 'unavailable' }
        }
        validatedProgramsMap.set(p.id, {
          id: p.id,
          name: p.name,
        })
      }
    }

    // Step 7: Construct certificates list with deterministic sort
    const mappedCertificates: PublicPortfolioCertificateDTO[] = []
    const enrollmentLookup = new Map<string, ValidatedEnrollment>()
    for (const e of validatedEnrollments) {
      enrollmentLookup.set(e.id, e)
    }

    for (const cert of validatedCerts) {
      const enr = enrollmentLookup.get(cert.enrollment_id)
      if (!enr) {
        return { state: 'unavailable' }
      }
      const batch = validatedBatchesMap.get(enr.batch_id)
      if (!batch) {
        return { state: 'unavailable' }
      }
      const prog = validatedProgramsMap.get(batch.program_id)
      if (!prog) {
        return { state: 'unavailable' }
      }

      mappedCertificates.push({
        certificateNumber: cert.certificate_number,
        programName: prog.name,
        batchName: batch.name,
        issuedAt: cert.issued_at,
        status: 'valid',
      })
    }

    const sortedCertificates = sortPortfolioCertificates(mappedCertificates)

    // Step 8: Final Recheck Gate BEFORE returning found
    // Multi-query nontransactional mitigation: re-verify user moderation and owner consent with fresh queries
    const resFinalUser = await admin
      .from('users')
      .select('id, username, portfolio_status')
      .eq('username', username)
      .limit(2)

    if (!isCleanSuccessResponse(resFinalUser)) {
      return { state: 'unavailable' }
    }

    if (resFinalUser.data.length === 0) {
      return { state: 'not_found' }
    }

    if (resFinalUser.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const finalUser = resFinalUser.data[0] as Record<string, unknown>
    if (
      !finalUser ||
      typeof finalUser !== 'object' ||
      Array.isArray(finalUser) ||
      !('id' in finalUser) ||
      !('username' in finalUser) ||
      !('portfolio_status' in finalUser)
    ) {
      return { state: 'unavailable' }
    }

    if (finalUser.id !== validatedUserId || finalUser.username !== username) {
      return { state: 'unavailable' }
    }

    if (finalUser.portfolio_status === true) {
      // eligible, proceed
    } else if (finalUser.portfolio_status === false || finalUser.portfolio_status === null) {
      return { state: 'not_found' }
    } else {
      return { state: 'unavailable' }
    }

    const resFinalConsent = await admin
      .from('portfolio_publication_consents')
      .select('user_id, owner_opt_in, consented_at, withdrawn_at, consent_version')
      .eq('user_id', validatedUserId)
      .limit(2)

    if (!isCleanSuccessResponse(resFinalConsent)) {
      return { state: 'unavailable' }
    }

    if (resFinalConsent.data.length === 0) {
      return { state: 'not_found' }
    }

    if (resFinalConsent.data.length !== 1) {
      return { state: 'unavailable' }
    }

    const finalConsentRow = resFinalConsent.data[0] as Record<string, unknown>
    if (
      !finalConsentRow ||
      typeof finalConsentRow !== 'object' ||
      Array.isArray(finalConsentRow) ||
      !('user_id' in finalConsentRow) ||
      finalConsentRow.user_id !== validatedUserId
    ) {
      return { state: 'unavailable' }
    }

    const finalConsentEval = validateConsentRow(finalConsentRow, validatedUserId)
    if (finalConsentEval.state === 'private') {
      return { state: 'not_found' }
    }
    if (finalConsentEval.state !== 'active') {
      return { state: 'unavailable' }
    }

    return {
      state: 'found',
      data: {
        fullName: nameCheck.value,
        tagline: taglineCheck.value,
        bio: bioCheck.value,
        certificates: sortedCertificates,
      },
    }
  } catch {
    return { state: 'unavailable' }
  }
}

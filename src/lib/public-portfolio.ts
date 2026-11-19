import {
  ASCII_CONTROL_REGEX,
  normalizePublicCertificateToken,
  parseAndValidateIssuedAt,
  isStrictUuid,
  isNonBlankBoundedScalar,
} from './public-certificate'

export type PublicCertificateStatus = 'valid'

export interface PublicPortfolioCertificateDTO {
  certificateNumber: string
  programName: string
  batchName: string
  issuedAt: string | null
  status: PublicCertificateStatus
}

export interface PublicPortfolioDTO {
  fullName: string
  tagline: string | null
  bio: string | null
  certificates: PublicPortfolioCertificateDTO[]
}

export type PublicPortfolioLookupResult =
  | { state: 'found'; data: PublicPortfolioDTO }
  | { state: 'not_found' }
  | { state: 'unavailable' }

export const MIN_PORTFOLIO_USERNAME_LENGTH = 1
export const MAX_PORTFOLIO_USERNAME_LENGTH = 80

export const MAX_PORTFOLIO_NAME_LENGTH = 200
export const MAX_PORTFOLIO_TAGLINE_LENGTH = 300
export const MAX_PORTFOLIO_BIO_LENGTH = 5000
export const MAX_PORTFOLIO_RELATIONS_CAP = 100
export const PORTFOLIO_RELATIONS_QUERY_LIMIT = 101

export const REQUIRED_CONSENT_VERSION = 'portfolio-public-v1'

// Exact lowercase ASCII alphanumeric and hyphen characters: [a-z0-9-]
export const PORTFOLIO_USERNAME_REGEX = /^[a-z0-9-]+$/

// Disallowed control characters in multiline bio (allows \t (0x09), \n (0x0A), \r (0x0D))
export const BIO_DISALLOWED_CONTROL_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/

/**
 * Pure normalizer for public portfolio usernames.
 * Contract:
 * - ONLY string input accepted; rejects non-string types.
 * - Rejects any raw ASCII control characters anywhere before validation.
 * - Exact lowercase ASCII alphanumeric and hyphen characters only: [a-z0-9-].
 * - Bounded length: 1 to 80 characters.
 * - Strictly NO trimming, NO case folding, NO double decoding (fails closed on non-canonical input).
 *
 * Compatibility note:
 * Existing UI and registration rules permit lowercase [a-z0-9-]. Non-canonical formats
 * (e.g., uppercase letters, spaces, percent-encodings) are rejected fail-closed to prevent
 * bypasses or ambiguous lookups.
 */
export function normalizePublicPortfolioUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null
  }
  // Reject ASCII control characters anywhere in raw input
  if (ASCII_CONTROL_REGEX.test(raw)) {
    return null
  }
  // Bounded length 1 to 80 characters
  if (raw.length < MIN_PORTFOLIO_USERNAME_LENGTH || raw.length > MAX_PORTFOLIO_USERNAME_LENGTH) {
    return null
  }
  // Exact lowercase ASCII alphanumeric and hyphen, no spaces, no uppercase
  if (!PORTFOLIO_USERNAME_REGEX.test(raw)) {
    return null
  }
  return raw
}

/**
 * Validates portfolio user full_name:
 * - Must be non-blank string, max 200 chars, no ASCII controls.
 */
export function validatePortfolioFullName(raw: unknown): { valid: boolean; value: string | null } {
  if (typeof raw !== 'string') {
    return { valid: false, value: null }
  }
  if (ASCII_CONTROL_REGEX.test(raw)) {
    return { valid: false, value: null }
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0 || raw.length > MAX_PORTFOLIO_NAME_LENGTH) {
    return { valid: false, value: null }
  }
  return { valid: true, value: trimmed }
}

/**
 * Validates portfolio user tagline:
 * - Contract: nullable means ONLY null | string.
 * - null is valid and yields null.
 * - undefined or non-string/non-null types are malformed (valid: false).
 * - Optional blank string normalizes to null.
 * - Max 300 chars, no ASCII controls.
 */
export function validatePortfolioTagline(raw: unknown): { valid: boolean; value: string | null } {
  if (raw === null) {
    return { valid: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { valid: false, value: null }
  }
  if (ASCII_CONTROL_REGEX.test(raw)) {
    return { valid: false, value: null }
  }
  if (raw.length > MAX_PORTFOLIO_TAGLINE_LENGTH) {
    return { valid: false, value: null }
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return { valid: true, value: null }
  }
  return { valid: true, value: trimmed }
}

/**
 * Validates portfolio user bio:
 * - Contract: nullable means ONLY null | string.
 * - null is valid and yields null.
 * - undefined or non-string/non-null types are malformed (valid: false).
 * - Multiline plain text, max 5000 chars.
 * - Allows \t, \r, \n only among ASCII controls; rejects any other ASCII control characters.
 * - Optional blank string normalizes to null.
 */
export function validatePortfolioBio(raw: unknown): { valid: boolean; value: string | null } {
  if (raw === null) {
    return { valid: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { valid: false, value: null }
  }
  if (BIO_DISALLOWED_CONTROL_REGEX.test(raw)) {
    return { valid: false, value: null }
  }
  if (raw.length > MAX_PORTFOLIO_BIO_LENGTH) {
    return { valid: false, value: null }
  }
  if (raw.trim().length === 0) {
    return { valid: true, value: null }
  }
  return { valid: true, value: raw }
}

export type ConsentEvaluationResult =
  | { state: 'active' }
  | { state: 'private' }
  | { state: 'malformed' }

/**
 * Validates a portfolio_publication_consents row:
 * - Required fields: user_id, owner_opt_in, consented_at, withdrawn_at, consent_version.
 * - user_id must match expectedUserId.
 * - owner_opt_in must be a boolean.
 * - State coherence:
 *   - 'active': owner_opt_in === true, consent_version === 'portfolio-public-v1',
 *     withdrawn_at === null, consented_at is strict valid timestamptz.
 *   - 'private': valid inactive state:
 *     (a) owner_opt_in === false, consented_at === null, consent_version === null,
 *         never-consented allows optional valid withdrawal timestamp (withdrawn_at is null OR valid timestamptz)
 *     (b) owner_opt_in === false, consent_version === 'portfolio-public-v1', consented_at is strict valid timestamptz,
 *         withdrawn_at is strict valid timestamptz (withdrawn)
 *   - 'malformed': any other combination, unknown versions, naive timestamps, date rollovers, etc.
 */
export function validateConsentRow(
  rawRow: unknown,
  expectedUserId: string
): ConsentEvaluationResult {
  if (!rawRow || typeof rawRow !== 'object' || Array.isArray(rawRow)) {
    return { state: 'malformed' }
  }
  const row = rawRow as Record<string, unknown>

  if (
    !('user_id' in row) ||
    !('owner_opt_in' in row) ||
    !('consented_at' in row) ||
    !('withdrawn_at' in row) ||
    !('consent_version' in row)
  ) {
    return { state: 'malformed' }
  }

  if (typeof row.user_id !== 'string' || row.user_id !== expectedUserId || !isStrictUuid(row.user_id)) {
    return { state: 'malformed' }
  }

  if (typeof row.owner_opt_in !== 'boolean') {
    return { state: 'malformed' }
  }

  // Active consent check
  if (row.owner_opt_in === true) {
    if (row.consent_version !== REQUIRED_CONSENT_VERSION || row.withdrawn_at !== null) {
      return { state: 'malformed' }
    }
    const consentedCheck = parseAndValidateIssuedAt(row.consented_at)
    if (!consentedCheck.valid || consentedCheck.value === null) {
      return { state: 'malformed' }
    }
    return { state: 'active' }
  }

  // Inactive / withdrawn checks (owner_opt_in === false)
  // Subcase 1: Never consented (consented_at IS NULL AND consent_version IS NULL)
  // 000012 CHECK allows optional valid withdrawn_at timestamp in never-consented state
  if (row.consented_at === null && row.consent_version === null) {
    if (row.withdrawn_at === null) {
      return { state: 'private' }
    }
    const withdrawnCheck = parseAndValidateIssuedAt(row.withdrawn_at)
    if (withdrawnCheck.valid && withdrawnCheck.value !== null) {
      return { state: 'private' }
    }
    return { state: 'malformed' }
  }

  // Subcase 2: Formerly consented, now withdrawn
  if (row.consent_version === REQUIRED_CONSENT_VERSION) {
    const consentedCheck = parseAndValidateIssuedAt(row.consented_at)
    const withdrawnCheck = parseAndValidateIssuedAt(row.withdrawn_at)
    if (
      consentedCheck.valid &&
      consentedCheck.value !== null &&
      withdrawnCheck.valid &&
      withdrawnCheck.value !== null
    ) {
      return { state: 'private' }
    }
  }

  return { state: 'malformed' }
}

/**
 * Deterministic sorting for public portfolio certificates:
 * - issuedAt descending (most recent first, null values placed last).
 * - tie-breaker: certificateNumber ascending.
 */
export function sortPortfolioCertificates(
  certs: PublicPortfolioCertificateDTO[]
): PublicPortfolioCertificateDTO[] {
  return [...certs].sort((a, b) => {
    if (a.issuedAt !== null && b.issuedAt !== null) {
      const timeDiff = new Date(b.issuedAt).getTime() - new Date(a.issuedAt).getTime()
      if (timeDiff !== 0) return timeDiff
    } else if (a.issuedAt !== null && b.issuedAt === null) {
      return -1
    } else if (a.issuedAt === null && b.issuedAt !== null) {
      return 1
    }
    return a.certificateNumber.localeCompare(b.certificateNumber)
  })
}

/**
 * Validates a certificate number string against exact identity rules:
 * - Must be non-empty string, length <= 200.
 * - Must match normalizePublicCertificateToken without ANY mutation or trimming.
 * - Rejects any outer whitespace or non-canonical form.
 */
export function isExactPublicCertificateNumber(val: unknown): val is string {
  if (typeof val !== 'string' || val.length === 0 || val.length > 200) {
    return false
  }
  const normalized = normalizePublicCertificateToken(val)
  return normalized === val
}

export {
  isStrictUuid,
  isNonBlankBoundedScalar,
  normalizePublicCertificateToken,
  parseAndValidateIssuedAt,
}

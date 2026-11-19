export type PublicCertificateStatus = 'valid' | 'revoked'

export interface PublicCertificateDTO {
  recipientName: string
  certificateNumber: string
  programName: string
  batchName: string
  issuedAt: string | null
  status: PublicCertificateStatus
}

export type PublicCertificateLookupResult =
  | { state: 'found'; data: PublicCertificateDTO }
  | { state: 'not_found' }
  | { state: 'unavailable' }

export const MAX_CERTIFICATE_TOKEN_LENGTH = 200

// ASCII control characters (0x00-0x1F, 0x7F) including \0, \r, \n, \t, etc.
export const ASCII_CONTROL_REGEX = /[\x00-\x1F\x7F]/

// Strict UUID regex for canonical 8-4-4-4-12 representation
export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Allowlist: letters, digits, hyphen, underscore, slash
const CERTIFICATE_TOKEN_REGEX = /^[A-Za-z0-9\-_/]+$/

/**
 * Checks whether an ID string is a strictly formatted UUID without any leading/trailing whitespace
 * or control characters (exactly 36 characters matching UUID regex).
 */
export function isStrictUuid(id: unknown): id is string {
  return typeof id === 'string' && id.length === 36 && UUID_REGEX.test(id)
}

/**
 * Validates a scalar string property to ensure it is non-blank, bounded in length,
 * and contains no ASCII control characters.
 */
export function isNonBlankBoundedScalar(val: unknown, maxLen = 200): val is string {
  return (
    typeof val === 'string' &&
    !ASCII_CONTROL_REGEX.test(val) &&
    val.trim().length > 0 &&
    val.length <= maxLen
  )
}

/**
 * Shared pure normalizer for certificate lookup tokens (verification codes and certificate numbers).
 * Strictly rejects any ASCII control characters anywhere in the raw input BEFORE trimming.
 * Trims ordinary ASCII spaces (0x20) ONLY, preserving inner structure and Unicode.
 * Strictly enforces allowlist: letters, digits, hyphen, underscore, slash.
 * Rejects commas, quotes, parentheses, %, backslash, query, hash, dots, inner spaces, etc.
 * Preserves exact case without arbitrary mutation.
 */
export function normalizePublicCertificateToken(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null
  }
  // Reject ASCII control characters anywhere in the raw token before trimming
  if (ASCII_CONTROL_REGEX.test(raw)) {
    return null
  }
  // Trim ordinary ASCII spaces (0x20) only from outer boundaries
  const trimmed = raw.replace(/^ +| +$/g, '')
  if (trimmed.length === 0 || trimmed.length > MAX_CERTIFICATE_TOKEN_LENGTH) {
    return null
  }
  if (!CERTIFICATE_TOKEN_REGEX.test(trimmed)) {
    return null
  }
  return trimmed
}

/**
 * Real calendar validation checking leap years (including century leap rules)
 * and correct day counts per month.
 */
export function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1) {
    return false
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day <= daysInMonth[month - 1]
}

/**
 * Strict parser and validator for PostgREST ISO timestamptz strings.
 * Requires:
 * - Exactly null OR non-empty string.
 * - Explicit date, time, and timezone (Z or numeric offset [+-]HH:MM).
 * - Real calendar dates (detects rollover like Feb 29 on non-leap years or month rollovers).
 * - Strict timezone offset bounds: UTC-14:00 to UTC+14:00 (rejects ±14:01..59 and >14).
 * Rejects undefined, missing property, timezone-naive, date-only, and invalid dates.
 * Returns normalized ISO 8601 UTC string or null.
 */
export function parseAndValidateIssuedAt(raw: unknown): { valid: boolean; value: string | null } {
  if (raw === null) {
    return { valid: true, value: null }
  }
  if (typeof raw !== 'string') {
    return { valid: false, value: null }
  }
  const trimmed = raw.trim()
  if (trimmed.length < 19 || trimmed.length > 40) {
    return { valid: false, value: null }
  }
  const isoRegex = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2})?)$/
  const match = trimmed.match(isoRegex)
  if (!match) {
    return { valid: false, value: null }
  }
  const year = parseInt(match[1], 10)
  const month = parseInt(match[2], 10)
  const day = parseInt(match[3], 10)
  if (!isValidCalendarDate(year, month, day)) {
    return { valid: false, value: null }
  }
  const hour = parseInt(match[4], 10)
  const minute = parseInt(match[5], 10)
  const second = parseInt(match[6], 10)
  if (hour > 23 || minute > 59 || second > 59) {
    return { valid: false, value: null }
  }
  const tz = match[8]
  if (tz !== 'Z') {
    const tzMatch = tz.match(/^([+-])(\d{2})(?::?(\d{2}))?$/)
    if (!tzMatch) {
      return { valid: false, value: null }
    }
    const tzHour = parseInt(tzMatch[2], 10)
    const tzMin = tzMatch[3] ? parseInt(tzMatch[3], 10) : 0
    // Enforce strict UTC-14:00 to UTC+14:00 boundary
    if (tzHour > 14 || tzMin > 59 || (tzHour === 14 && tzMin !== 0)) {
      return { valid: false, value: null }
    }
  }
  const dateObj = new Date(trimmed)
  if (isNaN(dateObj.getTime())) {
    return { valid: false, value: null }
  }
  return { valid: true, value: dateObj.toISOString() }
}

/**
 * Pure client-safe date formatter for public certificate display.
 * Employs strict calendar validation and deterministic UTC projection.
 */
export function formatCertificateDate(isoDate: string | null): string {
  if (isoDate === null) {
    return 'Tidak tercatat'
  }
  const validated = parseAndValidateIssuedAt(isoDate)
  if (!validated.valid || validated.value === null) {
    return 'Tidak tercatat'
  }
  try {
    const d = new Date(validated.value)
    return d.toLocaleDateString('id-ID', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    })
  } catch {
    return 'Tidak tercatat'
  }
}

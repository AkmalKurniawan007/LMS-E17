/**
 * src/lib/checkout-confirmation.ts
 *
 * Client-safe pure shared types and helper functions for marketing order confirmation.
 * Contains ZERO server-only imports, ZERO environment variable reads, and ZERO side-effects.
 */

export type ConfirmationOutcome = 'not_started' | 'confirmed' | 'requires_review'

export type ConfirmCheckoutOrderResult =
  | {
      success: true
      outcome: 'confirmed'
      orderId: string
      status: 'confirmed' | 'paid'
      warning?: string
    }
  | {
      success: false
      outcome: 'not_started'
      error: string
    }
  | {
      success: false
      outcome: 'requires_review'
      error: string
    }

export type ParsedExpiryResult =
  | { valid: true; iso: string | null }
  | { valid: false; error: string }

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(id: unknown): id is string {
  return typeof id === 'string' && id.length === 36 && UUID_REGEX.test(id)
}

export function isValidTargetStatus(val: unknown): val is 'confirmed' | 'paid' {
  return val === 'confirmed' || val === 'paid'
}

export const CANONICAL_VIDEO_TIERS: ReadonlySet<string> = new Set(['junior', 'expert'])
export const SUPPORTED_PRIOR_VIDEO_TIERS: ReadonlySet<string> = new Set(['junior', 'expert', 'complete', 'bootcamp'])
export const CANONICAL_ENROLLMENT_TIERS: ReadonlySet<string> = new Set(['expert', 'complete', 'bootcamp'])

export const SAFE_TIER_RANK: Readonly<Record<string, number>> = Object.freeze(
  Object.assign(Object.create(null), {
    junior: 1,
    expert: 2,
    complete: 3,
    bootcamp: 4,
  })
)

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:Z|([+-]\d{2}:\d{2}))$/

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function getDaysInMonth(year: number, month: number): number {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return days[month - 1] ?? 0
}

/**
 * Validates calendar date without rollover (e.g. Feb 31, Apr 31 reject before mutation).
 * Returns canonical ISO string, or null for lifetime.
 * Rejects expired dates if requested expiry <= nowMs.
 */
export function parseAndValidateExpiry(
  input: unknown,
  nowMs: number = Date.now()
): ParsedExpiryResult {
  if (input === null || input === undefined || input === '') {
    return { valid: true, iso: null }
  }

  if (typeof input !== 'string') {
    return { valid: false, error: 'Format tanggal kedaluwarsa tidak valid.' }
  }

  const trimmed = input.trim()
  if (trimmed === '') {
    return { valid: true, iso: null }
  }

  let year: number
  let month: number
  let day: number
  let parsedDate: Date

  const dateMatch = trimmed.match(DATE_ONLY_REGEX)
  if (dateMatch) {
    year = parseInt(dateMatch[1], 10)
    month = parseInt(dateMatch[2], 10)
    day = parseInt(dateMatch[3], 10)

    if (month < 1 || month > 12) {
      return { valid: false, error: 'Bulan kedaluwarsa tidak valid.' }
    }
    const maxDay = getDaysInMonth(year, month)
    if (day < 1 || day > maxDay) {
      return { valid: false, error: 'Tanggal kalender tidak valid.' }
    }

    parsedDate = new Date(`${trimmed}T00:00:00.000Z`)
  } else {
    const isoMatch = trimmed.match(ISO_DATETIME_REGEX)
    if (!isoMatch) {
      return { valid: false, error: 'Format tanggal kedaluwarsa tidak valid.' }
    }

    year = parseInt(isoMatch[1], 10)
    month = parseInt(isoMatch[2], 10)
    day = parseInt(isoMatch[3], 10)
    const hour = parseInt(isoMatch[4], 10)
    const min = parseInt(isoMatch[5], 10)
    const sec = parseInt(isoMatch[6], 10)

    if (month < 1 || month > 12) {
      return { valid: false, error: 'Bulan kedaluwarsa tidak valid.' }
    }
    const maxDay = getDaysInMonth(year, month)
    if (day < 1 || day > maxDay) {
      return { valid: false, error: 'Tanggal kalender tidak valid.' }
    }
    if (hour < 0 || hour > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) {
      return { valid: false, error: 'Komponen waktu kedaluwarsa tidak valid.' }
    }

    parsedDate = new Date(trimmed)
  }

  if (isNaN(parsedDate.getTime())) {
    return { valid: false, error: 'Format tanggal kedaluwarsa tidak valid.' }
  }

  if (parsedDate.getTime() <= nowMs) {
    return { valid: false, error: 'Masa aktif tidak boleh di masa lampau.' }
  }

  return { valid: true, iso: parsedDate.toISOString() }
}

export function validateAdminNotes(
  notes: unknown
): { valid: true; notes: string | null } | { valid: false; error: string } {
  if (notes === undefined || notes === null || notes === '') {
    return { valid: true, notes: null }
  }
  if (typeof notes !== 'string') {
    return { valid: false, error: 'Catatan admin harus berupa teks.' }
  }
  const trimmed = notes.trim()
  if (trimmed.length > 2000) {
    return { valid: false, error: 'Catatan admin maksimal 2000 karakter.' }
  }
  return { valid: true, notes: trimmed === '' ? null : trimmed }
}

export const ALLOWED_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ['confirmed', 'paid', 'rejected', 'cancelled'],
  confirmed: ['rejected', 'cancelled'],
  paid: ['rejected', 'cancelled'],
  rejected: [],
  cancelled: [],
  refunded: [],
}

export function getAllowedStatusTransitions(currentStatus: string): string[] {
  return [...(ALLOWED_STATUS_TRANSITIONS[currentStatus] ?? [])]
}

export function isAllowedStatusTransition(currentStatus: string, targetStatus: string): boolean {
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus]
  if (!allowed) return false
  return allowed.includes(targetStatus)
}

export const UNKNOWN_CONFIRMATION_MESSAGE =
  'Hasil konfirmasi belum dapat dipastikan. Sebagian data mungkin sudah tersimpan; jangan konfirmasi ulang sebelum pemeriksaan.'

export function formatReviewWarning(serverError?: string | null): string {
  if (!serverError || serverError.trim() === '') {
    return UNKNOWN_CONFIRMATION_MESSAGE
  }
  if (serverError.includes('jangan konfirmasi ulang')) {
    return serverError
  }
  return `${serverError} (Status pesanan perlu pemeriksaan; jangan konfirmasi ulang sebelum pemeriksaan).`
}

export type ClassifiedReceipt =
  | { kind: 'success'; orderId: string; status: 'confirmed' | 'paid'; warning?: string }
  | { kind: 'not_started'; error: string }
  | { kind: 'requires_review'; message: string }

/**
 * Pure receipt classifier enforcing strict boolean + outcome shape and matching identities.
 * Rejects null, arrays, empty objects, missing fields, wrong orderId, wrong status, or contradictory shapes.
 */
export function classifyConfirmationReceipt(
  raw: unknown,
  expectedOrderId: string,
  expectedTargetStatus: 'confirmed' | 'paid'
): ClassifiedReceipt {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { kind: 'requires_review', message: UNKNOWN_CONFIRMATION_MESSAGE }
  }

  const r = raw as Record<string, unknown>

  // Positive success must be strictly coherent
  if (r.success === true) {
    if (
      r.outcome === 'confirmed' &&
      typeof r.orderId === 'string' &&
      r.orderId === expectedOrderId &&
      typeof r.status === 'string' &&
      r.status === expectedTargetStatus
    ) {
      return {
        kind: 'success',
        orderId: r.orderId,
        status: r.status as 'confirmed' | 'paid',
        warning: typeof r.warning === 'string' ? r.warning : undefined,
      }
    }
    // Any malformed or mismatched fields on success: true => requires_review
    return { kind: 'requires_review', message: UNKNOWN_CONFIRMATION_MESSAGE }
  }

  // Explicit pre-flight denial (not_started)
  if (r.success === false && r.outcome === 'not_started') {
    if (typeof r.error === 'string' && r.error.trim() !== '') {
      return { kind: 'not_started', error: r.error }
    }
    return { kind: 'requires_review', message: UNKNOWN_CONFIRMATION_MESSAGE }
  }

  // Explicit review outcome
  if (r.success === false && r.outcome === 'requires_review') {
    return {
      kind: 'requires_review',
      message: formatReviewWarning(typeof r.error === 'string' ? r.error : null),
    }
  }

  // Any legacy or contradictory payload (e.g. success: false with missing outcome, or unexpected outcome)
  return { kind: 'requires_review', message: UNKNOWN_CONFIRMATION_MESSAGE }
}

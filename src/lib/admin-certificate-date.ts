/**
 * Shared pure date formatting helper for admin certificate interfaces.
 * Strictly scoped to admin certificate timestamp presentation.
 * Formats valid ISO/RFC explicit-zone timestamps with Indonesian locale ('id-ID').
 *
 * Guarantees:
 * - Requires full timestamp: date (YYYY-MM-DD), separator ('T' or single space), time (HH:MM:SS),
 *   optional fractional seconds, and an EXPLICIT timezone ('Z', 'z', or bounded offset '[+-]HH:MM').
 * - Date-only, zoneless, and malformed strings yield neutral fallback ('-' or custom).
 * - Disallows raw control characters before trimming (newlines, tabs, null bytes, escapes).
 * - Strict calendar validation (1..12 months, leap year February 29, rejecting rollover dates like Feb 31).
 * - Bounded timezone offsets: absolute offset <= 14:00 (at hour 14, minutes must be 00), minutes <= 59.
 * - Prevents synthetic 1970 epoch (from null/0 coercion), synthetic current time ('now'), or 'Invalid Date'.
 * - Preserves legitimately recorded historical timestamps (including valid 1970 calendar timestamps).
 * - Preserves existing id-ID long and short local formats without unrequested timezone mutation.
 */

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] || 0;
}

export function parseAdminCertificateDate(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;

  // Disallow raw controls before trim (tabs, newlines, carriage returns, null bytes, escapes)
  if (/[\x00-\x1f\x7f]/.test(value)) return null;

  const trimmed = value.trim();
  if (!trimmed) return null;

  // Strict bounded explicit-zone timestamp regex:
  // Requires YYYY-MM-DD, separator ('T' or single space), HH:MM:SS, optional fractional seconds,
  // and explicit zone ('Z', 'z', or [+-]HH:MM / [+-]HH)
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:([Zz])|([+-])(\d{2})(?::?(\d{2}))?)$/.exec(trimmed);
  if (!match) return null;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);

  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;

  const hour = parseInt(match[4], 10);
  const minute = parseInt(match[5], 10);
  const second = parseInt(match[6], 10);

  if (hour < 0 || hour > 23) return null;
  if (minute < 0 || minute > 59) return null;
  if (second < 0 || second > 59) return null;

  // Bound the absolute offset identically for both signs.
  if (match[9] !== undefined) {
    const tzHours = parseInt(match[10], 10);
    const tzMins = match[11] !== undefined ? parseInt(match[11], 10) : 0;

    if (tzMins > 59 || tzHours > 14 || (tzHours === 14 && tzMins !== 0)) return null;
  }

  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export function formatAdminCertificateDateLong(
  value: unknown,
  fallback = '-'
): string {
  const d = parseAdminCertificateDate(value);
  if (!d) return fallback;
  return d.toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function formatAdminCertificateDateShort(
  value: unknown,
  fallback = '-'
): string {
  const d = parseAdminCertificateDate(value);
  if (!d) return fallback;
  return d.toLocaleDateString('id-ID');
}

import type { MidtransPaymentDTO } from './midtrans-checkout';

export const MIDTRANS_CANCEL_PENDING = 'Pembatalan diminta, menunggu konfirmasi Midtrans. Jangan membayar ulang; periksa status pesanan yang sama.';
export const MIDTRANS_CANCEL_REVIEW = 'Pembatalan perlu ditinjau. Jangan membayar ulang; periksa pesanan atau hubungi admin.';
export const MIDTRANS_CANCEL_UNKNOWN = 'Hasil pembatalan belum dapat dipastikan. Jangan membayar ulang; periksa pesanan atau hubungi admin.';

export type PresentationLocale = 'id' | 'en';
const asLocale = (locale?: string): PresentationLocale => (locale === 'en' ? 'en' : 'id');

const CANCEL_MESSAGES = {
  id: { pending: MIDTRANS_CANCEL_PENDING, review: MIDTRANS_CANCEL_REVIEW, unknown: MIDTRANS_CANCEL_UNKNOWN },
  en: {
    pending: 'Cancellation requested, waiting for Midtrans confirmation. Do not pay again; check the status of the same order.',
    review: 'The cancellation needs review. Do not pay again; check your order or contact the admin.',
    unknown: 'The cancellation result could not be confirmed. Do not pay again; check your order or contact the admin.',
  },
} as const;

export function midtransCancelMessage(kind: 'pending' | 'review' | 'unknown', locale?: string): string {
  return CANCEL_MESSAGES[asLocale(locale)][kind];
}

/** The server action supplies the DTO; never apply a response to another checkout context. */
export const MIDTRANS_CORE_METHOD_LABELS = { qris: 'QRIS', bni_va: 'BNI Virtual Account', gopay: 'GoPay' } as const;

export function isMidtransPaymentFor(p: MidtransPaymentDTO | undefined, orderId: string, programId: string): p is MidtransPaymentDTO {
  return !!p && p.contractVersion === 2 && p.provider === 'midtrans' && p.environment === 'sandbox' &&
    p.orderId === orderId && p.programId === programId && p.currency === 'IDR' && Number.isSafeInteger(p.amount) &&
    !!p.pricing && Number.isSafeInteger(p.pricing.catalogAmount) && Number.isSafeInteger(p.pricing.creditAmount) &&
    p.pricing.ruleVersion === 'verified-package-difference-v1' &&
    ['awaiting_payment', 'received', 'needs_review', 'closed'].includes(p.paymentState) &&
    (p.materialState === 'available' ? p.paymentState === 'received' : p.materialState === 'unavailable') &&
    (p.paymentState === 'awaiting_payment' || (p.canPay === false && p.instructions === null));
}

export function isMidtransPaymentClosed(p: MidtransPaymentDTO): boolean {
  return p.paymentState === 'closed' && p.canPay === false && p.instructions === null &&
    p.reviewReason === null && p.materialState === 'unavailable';
}

const REVIEW_MESSAGES_EN: Record<NonNullable<MidtransPaymentDTO['reviewReason']>, string> = {
  legacy_ownership_unverified: 'Ownership history is not verified yet; an admin needs to check the proof.',
  financial_provenance_invalid: 'The payment proof or credit source is invalid; an admin needs to review material access.',
  source_unavailable: 'The credit source is unavailable; do not pay again.',
  source_reserved: 'The credit source is being used by another order; check your previous orders.',
  scope_mismatch: 'The order details differ from the payment proof; admin review is required.',
  account_configuration_changed: 'The payment account configuration changed; admin review is required.',
  provider_identity_mismatch: 'The provider payment identity does not match; admin review is required.',
  provider_status_unknown: 'The provider status is not certain yet; keep checking the same order.',
  amount_mismatch: 'The payment amount does not match; admin review is required.',
  whole_session_closure_unproven: 'Closure of the whole Snap session is not proven yet; do not make a new payment.',
  material_fulfillment_pending: 'Payment recorded; material access issuing still needs checking.',
  placement_requires_review: 'Class placement requires admin review; check material access separately.',
};

export function midtransReviewMessage(reason: MidtransPaymentDTO['reviewReason'], locale?: string): string | null {
  if (asLocale(locale) === 'en') return reason ? REVIEW_MESSAGES_EN[reason] || 'The order requires admin review.' : null;
  const messages: Record<NonNullable<MidtransPaymentDTO['reviewReason']>, string> = {
    legacy_ownership_unverified: 'Riwayat kepemilikan belum terverifikasi; admin perlu memeriksa bukti.',
    financial_provenance_invalid: 'Bukti pembayaran atau sumber kredit tidak valid; admin perlu meninjau hak materi.',
    source_unavailable: 'Sumber kredit tidak tersedia; jangan membayar ulang.',
    source_reserved: 'Sumber kredit sedang dipakai pesanan lain; periksa pesanan sebelumnya.',
    scope_mismatch: 'Rincian pesanan berbeda dari bukti pembayaran; perlu peninjauan admin.',
    account_configuration_changed: 'Konfigurasi akun pembayaran berubah; perlu peninjauan admin.',
    provider_identity_mismatch: 'Identitas pembayaran provider tidak cocok; perlu peninjauan admin.',
    provider_status_unknown: 'Status provider belum pasti; lanjutkan pemeriksaan pesanan yang sama.',
    amount_mismatch: 'Nominal pembayaran tidak cocok; perlu peninjauan admin.',
    whole_session_closure_unproven: 'Penutupan seluruh sesi Snap belum terbukti; jangan membuat pembayaran baru.',
    material_fulfillment_pending: 'Pembayaran tercatat; penerbitan hak materi masih perlu diperiksa.',
    placement_requires_review: 'Penempatan kelas memerlukan peninjauan admin; periksa hak materi secara terpisah.',
  };
  return reason ? messages[reason] || 'Pesanan memerlukan peninjauan admin.' : null;
}
export function midtransPaymentMessage(p: MidtransPaymentDTO, locale?: string): string {
  if (asLocale(locale) === 'en') {
    if (p.paymentState === 'received') {
      if (p.materialState !== 'available') return 'Payment received · materials not available yet · requires admin review';
      if (p.placementState === 'pending') return 'Payment received · materials available · waiting for class placement';
      if (p.placementState === 'active') return 'Payment received · materials available · class active';
      return 'Payment received · materials available · class not included in this purchase';
    }
    if (p.paymentState === 'closed') return 'Order closed. If you have already paid, contact the admin; do not pay again.';
    if (p.paymentState === 'needs_review' || p.reviewReason) return 'Payment requires admin review. Do not make a new payment.';
    return 'Waiting for payment. Continue only with the instructions for this same order; do not make a new payment.';
  }
  if (p.paymentState === 'received') {
    if (p.materialState !== 'available') return 'Pembayaran diterima · materi belum tersedia · memerlukan peninjauan admin';
    if (p.placementState === 'pending') return 'Pembayaran diterima · materi tersedia · menunggu penempatan kelas';
    if (p.placementState === 'active') return 'Pembayaran diterima · materi tersedia · kelas aktif';
    return 'Pembayaran diterima · materi tersedia · kelas tidak termasuk pembelian ini';
  }
  if (p.paymentState === 'closed') return 'Pesanan ditutup. Jika sudah membayar, hubungi admin; jangan membayar ulang.';
  if (p.paymentState === 'needs_review' || p.reviewReason) return 'Pembayaran memerlukan peninjauan admin. Jangan membuat pembayaran baru.';
  return 'Menunggu pembayaran. Lanjutkan hanya instruksi pesanan yang sama; jangan membuat pembayaran baru.';
}
export function safeMidtransRedirect(p: MidtransPaymentDTO): string | null {
  if (p.provider !== 'midtrans' || p.environment !== 'sandbox' || p.paymentState !== 'awaiting_payment' || !p.canPay || p.reviewReason || !p.instructions) return null;
  const { token, redirectUrl, clientKey } = p.instructions;
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(token) || typeof clientKey !== 'string' || !/^(?:SB-)?Mid-client-[A-Za-z0-9_-]{1,242}$/.test(clientKey)) return null;
  try {
    const u = new URL(redirectUrl);
    return u.origin === 'https://app.sandbox.midtrans.com' && !u.username && !u.password && !u.hash && !u.search && u.pathname === '/snap/v2/vtweb/' + token ? u.href : null;
  } catch { return null; }
}

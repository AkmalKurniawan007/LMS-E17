import type { MidtransPaymentDTO } from './midtrans-checkout';

export const MIDTRANS_CANCEL_PENDING = 'Pembatalan diminta, menunggu konfirmasi Midtrans. Jangan membayar ulang; periksa status pesanan yang sama.';
export const MIDTRANS_CANCEL_REVIEW = 'Pembatalan perlu ditinjau. Jangan membayar ulang; periksa pesanan atau hubungi admin.';
export const MIDTRANS_CANCEL_UNKNOWN = 'Hasil pembatalan belum dapat dipastikan. Jangan membayar ulang; periksa pesanan atau hubungi admin.';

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

export function midtransReviewMessage(reason: MidtransPaymentDTO['reviewReason']): string | null {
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
export function midtransPaymentMessage(p: MidtransPaymentDTO): string {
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

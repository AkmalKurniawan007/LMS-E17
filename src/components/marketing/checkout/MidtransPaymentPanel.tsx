"use client";

import { initialOwnerContext } from '@/lib/initial-owner-context';
import * as React from 'react';
import { Link } from '@/i18n/routing';
import { cancelMidtransCheckoutAction, reconcileMidtransPaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import { createClient } from '@/utils/supabase/client';
import { formatPrice } from '@/components/marketing/data/marketing-data';
import type { MidtransPaymentDTO } from '@/lib/payments/midtrans-checkout';
import {
  isMidtransPaymentClosed, isMidtransPaymentFor, midtransPaymentMessage, midtransReviewMessage, safeMidtransRedirect,
  MIDTRANS_CANCEL_PENDING, MIDTRANS_CANCEL_REVIEW, MIDTRANS_CANCEL_UNKNOWN,
} from '@/lib/payments/midtrans-presentation';
import { Button } from '@/components/ui/button';

/** Only explicit public DTO accepted. No notes, environment flags or SDK globals.
 * Use validated Sandbox redirect rather than trusting shared window.snap across accounts.
 */
export function MidtransPaymentPanel({ payment }: { payment: MidtransPaymentDTO }) {
  const [fresh, setFresh] = React.useState<MidtransPaymentDTO | null>(null);
  const [invalidated, setInvalidated] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [cancelState, setCancelState] = React.useState<'pending' | 'review' | 'unknown' | 'cancelled' | null>(null);
  const cancelHold = React.useRef(false);
  const lock = React.useRef(false);
  const [identityReady, setIdentityReady] = React.useState(false);
  const context = React.useMemo(() => ({}), [payment]);
  const active = React.useRef<object | null>(null);
  React.useLayoutEffect(() => {
    active.current = context;
    setFresh(null);
    setError('');
    setCancelState(null);
    setBusy(false);
    cancelHold.current = false;
    lock.current = false;
    return () => { active.current = null; };
  }, [context]);
  React.useEffect(() => {
    const client = createClient();
    // Every auth event clears owner instructions; fresh page read required.
    let alive = true;
    const invalidate = () => { active.current = null; setInvalidated(true); setIdentityReady(false); setFresh(null); };
    const identity = initialOwnerContext(invalidate);
    const subscription = client.auth.onAuthStateChange(identity.event);
    void client.auth.getUser().then(auth => {
      if (!alive || active.current === null) return;
      const id = auth.error === null ? auth.data?.user?.id || null : null;
      if (!identity.resolve(id)) return;
      if (id) setIdentityReady(true); else invalidate();
    }).catch(() => { if (alive) invalidate(); });
    return () => { alive = false; subscription.data.subscription.unsubscribe(); };
  }, []);
  const current = fresh?.orderId === payment.orderId ? fresh : payment;
  const check = async () => {
    if (!identityReady || lock.current || invalidated || active.current !== context) return;
    lock.current = true;
    setBusy(true);
    try {
      const result = await reconcileMidtransPaymentAction(payment.orderId);
      if (active.current !== context) return;
      if (result.success === true && isMidtransPaymentFor(result.payment, payment.orderId, payment.programId)) {
        setFresh(result.payment);
        setError('');
      } else setError('Stat​​us pembayaran belum dapat diverifikasi. Jangan membayar ulang; periksa pesanan atau hubungi admin.'.replace('\u200b\u200b', ''));
    } catch {
      if (active.current === context) setError('Status pembayaran belum dapat diverifikasi. Jangan membayar ulang; hubungi admin.');
    } finally {
      if (active.current === context) { lock.current = false; setBusy(false); }
    }
  };
  const canCancel = isMidtransPaymentFor(current, payment.orderId, payment.programId) &&
    current.paymentState === 'awaiting_payment' && current.materialState === 'unavailable' && current.reviewReason === null;
  const cancel = async () => {
    if (!canCancel || !identityReady || invalidated || lock.current || cancelHold.current || active.current !== context) return;
    if (!window.confirm('Batalkan pesanan? Jika sudah membayar, jangan membayar ulang dan hubungi admin.')) return;
    lock.current = true;
    cancelHold.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await cancelMidtransCheckoutAction(payment.orderId);
      if (active.current !== context) return;
      if (result?.success !== true || !isMidtransPaymentFor(result.payment, payment.orderId, payment.programId)) {
        setCancelState('unknown');
        return;
      }
      const next = result.payment;
      setFresh(next);
      if (result.cancelled === true && result.outcome === 'cancelled' && isMidtransPaymentClosed(next)) {
        setCancelState('cancelled');
      } else if (next.paymentState !== 'awaiting_payment' || next.reviewReason) {
        setCancelState('review'); // Keep the local hold; the authoritative projection controls the displayed status.
      } else if (result.cancelled === false && result.outcome === 'cancel_pending') {
        setCancelState('pending');
      } else {
        setCancelState(result.outcome === 'requires_review' ? 'review' : 'unknown');
      }
    } catch {
      if (active.current === context) setCancelState('unknown');
    } finally {
      if (active.current === context) { lock.current = false; setBusy(false); }
    }
  };
  if (invalidated) return <p role="alert">Sesi berubah. Muat ulang untuk memverifikasi pemilik pesanan.</p>;
  if (!identityReady) return <p role="status">Vérifikasi pemilik pesanan...</p>;
  const redirect = busy || cancelState !== null ? null : safeMidtransRedirect(current);
  let status = midtransPaymentMessage(current);
  if (cancelState === 'cancelled' && isMidtransPaymentClosed(current)) {
    status = 'Pesanan dibatalkan. Jika sudah membayar, hubungi admin; jangan membayar ulang.';
  } else if (current.paymentState === 'awaiting_payment' && !current.reviewReason) {
    if (cancelState === 'pending') status = MIDTRANS_CANCEL_PENDING;
    else if (cancelState === 'review') status = MIDTRANS_CANCEL_REVIEW;
    else if (cancelState) status = MIDTRANS_CANCEL_UNKNOWN;
  }
  return <section className="max-w-2xl mx-auto bg-white rounded-2xl border p-8 space-y-4">
    <h1 className="text-2xl font-bold">Midtrans Snap Sandbox — uang uji coba</h1>
    <p role="status">{status}</p>
    {current.reviewReason && <p role="alert">{midtransReviewMessage(current.reviewReason)}</p>}
    <dl>
      <dt>Harga katalog</dt><dd>{formatPrice(current.pricing.catalogAmount)}</dd>
      <dt>Kredit paket tervalidasi</dt><dd>{formatPrice(current.pricing.creditAmount)}</dd>
      <dt>Total pembayaran tersimpan</dt><dd>{formatPrice(current.amount)}</dd>
      <dt>Aturan harga</dt><dd>{current.pricing.ruleVersion}</dd>
    </dl>
    {redirect && <div className="space-y-2">
      <p className="text-sm text-slate-600">Metode pembayaran (QRIS/VA/e-wallet) dipilih di halaman Midtrans.</p>
      <a href={redirect} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-md bg-e17-primary px-4 py-2 text-sm font-bold text-slate-900 shadow-sm transition-colors duration-200 hover:bg-e17-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e17-navy focus-visible:ring-offset-2 active:scale-[0.98]" onClick={event => {
        if (active.current !== context || invalidated || lock.current || cancelHold.current || !safeMidtransRedirect(current)) event.preventDefault();
      }}>Lanjutkan pembayaran Sandbox yang sama</a>
    </div>}
    {current.canReconcile && <Button onClick={check} disabled={busy}>{busy ? 'Memproses...' : 'Periksa Status Pembayaran'}</Button>}
    {canCancel && cancelState === null && <Button type="button" variant="outline" onClick={cancel} disabled={busy}>Batalkan Pesanan Ini</Button>}
    {error && <p role="alert">{error}</p>}
    <Link href="/pembeli/kelas-saya">Periksa Kelas Saya</Link>
  </section>;
}

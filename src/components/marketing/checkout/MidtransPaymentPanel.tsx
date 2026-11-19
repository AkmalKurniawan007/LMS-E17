"use client";

import { initialOwnerContext } from '@/lib/initial-owner-context';
import * as React from 'react';
import { Link } from '@/i18n/routing';
import { reconcileMidtransPaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import { createClient } from '@/utils/supabase/client';
import { formatPrice } from '@/components/marketing/data/marketing-data';
import type { MidtransPaymentDTO } from '@/lib/payments/midtrans-checkout';
import { midtransPaymentMessage, midtransReviewMessage, safeMidtransRedirect } from '@/lib/payments/midtrans-presentation';
import { Button } from '@/components/ui/button';

/** Only explicit public DTO accepted. No notes, environment flags or SDK globals.
 * Use validated Sandbox redirect rather than trusting shared window.snap across accounts.
 */
export function MidtransPaymentPanel({ payment }: { payment: MidtransPaymentDTO }) {
  const [fresh, setFresh] = React.useState<MidtransPaymentDTO | null>(null);
  const [invalidated, setInvalidated] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const lock = React.useRef(false);
  const [identityReady, setIdentityReady] = React.useState(false);
  const context = React.useMemo(() => ({}), [payment]);
  const active = React.useRef<object | null>(null);
  React.useLayoutEffect(() => {
    active.current = context;
    setFresh(null);
    setError('');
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
      if (result.success && result.payment.orderId === payment.orderId && result.payment.programId === payment.programId) {
        setFresh(result.payment);
        setError('');
      } else setError('Stat​​us pembayaran belum dapat diverifikasi. Jangan membayar ulang; periksa pesanan atau hubungi admin.'.replace('\u200b\u200b', ''));
    } catch {
      if (active.current === context) setError('Status pembayaran belum dapat diverifikasi. Jangan membayar ulang; hubungi admin.');
    } finally {
      if (active.current === context) { lock.current = false; setBusy(false); }
    }
  };
  if (invalidated) return <p role="alert">Sesi berubah. Muat ulang untuk memverifikasi pemilik pesanan.</p>;
  if (!identityReady) return <p role="status">Vérifikasi pemilik pesanan...</p>;
  const redirect = safeMidtransRedirect(current);
  return <section className="max-w-2xl mx-auto bg-white rounded-2xl border p-8 space-y-4">
    <h1 className="text-2xl font-bold">Midtrans Snap Sandbox — uang uji coba</h1>
    <p role="status">{midtransPaymentMessage(current)}</p>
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
        if (active.current !== context || invalidated || !safeMidtransRedirect(current)) event.preventDefault();
      }}>Lanjutkan pembayaran Sandbox yang sama</a>
    </div>}
    {current.canReconcile && <Button onClick={check} disabled={busy}>{busy ? 'Memeriksa...' : 'Periksa Status Pembayaran'}</Button>}
    {error && <p role="alert">{error}</p>}
    <Link href="/pembeli/kelas-saya">Periksa Kelas Saya</Link>
  </section>;
}

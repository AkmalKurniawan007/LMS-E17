"use client";
import * as React from 'react';
import { getAdminMidtransPaymentAction, reconcileMidtransPaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import { listBundlePlacementBatchesAction, placeCheckoutBundleAction } from '@/app/(lms)/(dashboard)/admin/marketing/bundle-placement-actions';
import { midtransPaymentMessage, midtransReviewMessage } from '@/lib/payments/midtrans-presentation';
import type { MidtransPaymentDTO } from '@/lib/payments/midtrans-checkout';
import { Button } from '@/components/ui/button';

export function MidtransAdminPanel({ orderId }: { orderId: string }) {
  const [payment, setPayment] = React.useState<MidtransPaymentDTO | null>(null);
  const [batches, setBatches] = React.useState<{ id: string; name: string }[]>([]);
  const [batchId, setBatchId] = React.useState('');
  const [warning, setWarning] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const lock = React.useRef(false);
  const active = React.useRef<string | null>(null);
  React.useLayoutEffect(() => { active.current = orderId; return () => { active.current = null; }; }, [orderId]);
  React.useEffect(() => {
    let cancelled = false;
    setPayment(null); setBatches([]); setBatchId(''); setWarning('');
    getAdminMidtransPaymentAction(orderId).then(async r => {
      if (cancelled || !r.success || r.payment.orderId !== orderId) return;
      setPayment(r.payment);
      if (r.payment.paymentState === 'received' && r.payment.materialState === 'available' && r.payment.placementState === 'pending') {
        const list = await listBundlePlacementBatchesAction(orderId);
        if (!cancelled && list.success) setBatches(list.batches);
      }
    }).catch(() => { if (!cancelled) setWarning('Pembayaran belum dapat diverifikasi. Jangan mengubah status manual.'); });
    return () => { cancelled = true; };
  }, [orderId]);
  async function mutate(place: boolean) {
    if (lock.current || active.current !== orderId || (place && !batches.some(b => b.id === batchId))) return;
    lock.current = true; setBusy(true);
    try {
      const r = place ? await placeCheckoutBundleAction({ orderId, batchId }) : await reconcileMidtransPaymentAction(orderId);
      if (active.current !== orderId) return;
      if (r.success && r.payment.orderId === orderId) {
        setPayment(r.payment); setWarning(''); setBatchId('');
        if (r.payment.placementState === 'pending' && r.payment.materialState === 'available') {
          const list = await listBundlePlacementBatchesAction(orderId);
          if (active.current === orderId) setBatches(list.success ? list.batches : []);
        } else setBatches([]);
      } else setWarning('Hasil perlu diperiksa. Muat ulang pesanan; jangan mengubah status manual atau menerbitkan hak langsung.');
    } catch { if (active.current === orderId) setWarning('Hasil belum pasti. Periksa ulang pesanan sebelum tindakan berikutnya.'); }
    finally { if (active.current === orderId) { lock.current = false; setBusy(false); } }
  }
  return <section className="space-y-3">
    <h3>Midtrans Snap Sandbox</h3>
    <p>{payment ? midtransPaymentMessage(payment) : 'Status terkini belum terverifikasi.'}</p>
    {payment && <p>Harga katalog: {payment.pricing.catalogAmount} · Kredit tervalidasi: {payment.pricing.creditAmount} · Total tersimpan: {payment.amount} IDR · {payment.pricing.ruleVersion}</p>}
    <p>Pembayaran, materi, dan placement terpisah. Tidak tersedia konfirmasi lunas manual atau pemberian hak langsung.</p>
    {payment?.reviewReason && <p role="alert">{midtransReviewMessage(payment.reviewReason)}</p>}
    {warning && <p role="alert">{warning}</p>}
    <Button disabled={busy} onClick={() => mutate(false)}>Periksa Pembayaran</Button>
    {payment?.paymentState === 'received' && payment.materialState === 'available' && payment.placementState === 'pending' && <div>
      <label>Batch tujuan<select value={batchId} disabled={busy} onChange={e => setBatchId(e.target.value)}>
        <option value="">Pilih batch secara eksplisit</option>
        {batches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select></label>
      {!batches.length && <p>Tidak ada batch terverifikasi tersedia. Materi tetap terpisah dari placement.</p>}
      <Button disabled={busy || !batchId || !batches.some(b => b.id === batchId)} onClick={() => mutate(true)}>Tempatkan ke batch terpilih</Button>
    </div>}
  </section>;
}

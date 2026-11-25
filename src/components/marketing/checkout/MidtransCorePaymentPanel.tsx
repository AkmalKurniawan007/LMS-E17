'use client';

import React from 'react';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { reconcileOwnedMidtransCorePaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import type { MidtransCorePaymentDTO } from '@/lib/payments/midtrans-checkout.server';
import { MIDTRANS_CORE_METHOD_LABELS as names } from '@/lib/payments/midtrans-presentation';

const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const banners = {
  pending: ['Menunggu pembayaran', 'Selesaikan pembayaran dengan metode yang kamu pilih. Status akan diperbarui otomatis.'],
  paid: ['Transaksi selesai', 'Pembayaran tercatat. Materi sudah bisa dibuka di Kelas Saya.'],
  needs_review: ['Pembayaran perlu diperiksa', 'Admin sedang memeriksa pembayaran ini. Jangan membayar ulang.'],
  cancelled: ['Pesanan dibatalkan', 'Tagihan ini sudah tidak bisa dibayar.'],
  expired: ['Tagihan kedaluwarsa', 'Batas waktu pembayaran sudah lewat. Buat pesanan baru jika masih ingin membeli.'],
} as const;
const steps = [
  ['created', 'Transaksi Dibuat', 'Pesanan berhasil dibuat'],
  ['payment', 'Pembayaran', 'Silakan lakukan pembayaran'],
  ['processing', 'Sedang Diproses', 'Pembayaran sedang diverifikasi'],
  ['done', 'Transaksi Selesai', 'Akses materi sudah aktif'],
] as const;
const currentStep = { pending: 1, needs_review: 2, paid: 3, cancelled: -1, expired: -1 } as const;
const POLL_MS = 10000, RECOVER_MS = 2000, MAX_POLLS = 90;

function remaining(expiresAt: string | null, now: number) {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(end)) return null;
  const s = Math.max(0, Math.floor((end - now) / 1000));
  return `${Math.floor(s / 3600)} jam ${Math.floor((s % 3600) / 60)} menit ${s % 60} detik`;
}

export function MidtransCorePaymentPanel({ payment: original, summary }: {
  payment: MidtransCorePaymentDTO; summary?: { programName?: string | null; itemLabel?: string | null };
}) {
  const [updated, setUpdated] = React.useState<MidtransCorePaymentDTO | null>(null);
  const [copyMessage, setCopyMessage] = React.useState('');
  const [checkMessage, setCheckMessage] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  const [polls, setPolls] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());
  const inFlight = React.useRef(false);
  const payment = updated ?? original;
  const instructions = payment.status === 'pending' && payment.instructions?.method === payment.method ? payment.instructions : null;
  const step = currentStep[payment.status];
  const countdown = payment.status === 'pending' ? remaining(payment.expiresAt, now) : null;

  async function checkStatus(silent = false) {
    if (payment.status !== 'pending' || inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    if (!silent) setCheckMessage('');
    try {
      const result = await reconcileOwnedMidtransCorePaymentAction(payment.orderId);
      if (!result.success || result.payment.orderId !== payment.orderId || result.payment.programId !== payment.programId ||
        result.payment.amount !== payment.amount || result.payment.method !== payment.method) throw new Error('Unverified payment');
      const status = result.outcome === 'needs_review' ? 'needs_review' : result.payment.status;
      setUpdated({ ...result.payment, status, instructions: status === 'pending' ? result.payment.instructions : null });
      if (status === 'pending' && !silent) setCheckMessage('Pembayaran belum diterima. Status akan dicek otomatis.');
    } catch {
      if (!silent) setCheckMessage('Status belum dapat diverifikasi. Jangan bayar ulang.');
    } finally {
      inFlight.current = false;
      setChecking(false);
    }
  }

  // Automatic status: an exact provider inquiry for this order only; it never creates a new charge.
  React.useEffect(() => {
    if (payment.status !== 'pending' || polls >= MAX_POLLS) return;
    const timer = setTimeout(async () => {
      if (document.visibilityState === 'visible') await checkStatus(true);
      setPolls(n => n + 1);
    }, instructions ? POLL_MS : RECOVER_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment.status, polls, !!instructions]);

  React.useEffect(() => {
    if (!countdown) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  async function copyVa(number: string) {
    try {
      await navigator.clipboard.writeText(number);
      setCopyMessage('Nomor VA disalin.');
    } catch {
      setCopyMessage('Tidak bisa menyalin otomatis. Pilih nomor VA untuk menyalinnya.');
    }
  }

  const [title, subtitle] = banners[payment.status];
  const tone = payment.status === 'paid' ? 'bg-emerald-600' : payment.status === 'pending' ? 'bg-amber-500' : 'bg-slate-700';
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 text-slate-900">
      <section className={`rounded-2xl ${tone} px-6 py-10 text-center text-white`} aria-live="polite">
        <p className="text-sm font-semibold opacity-90">Midtrans Sandbox · uji coba, bukan pembayaran sungguhan</p>
        <h1 className="mt-2 text-3xl font-extrabold">{title}</h1>
        <p className="mt-2 font-medium">{subtitle}</p>
      </section>

      <section className="mt-8" aria-labelledby="progress-title">
        <h2 id="progress-title" className="text-lg font-bold">Progres Transaksi</h2>
        <ol className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {steps.map(([key, label, hint], i) => {
            const done = step >= 0 && (i < step || (payment.status === 'paid' && i === step));
            const current = i === step;
            return (
              <li key={key} data-step={key} aria-current={current ? 'step' : undefined}
                className={`rounded-xl border p-3 ${current ? 'border-amber-500 bg-amber-50' : done ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
                <p className={`font-bold ${done ? 'text-emerald-700' : current ? 'text-amber-700' : 'text-slate-500'}`}>{done ? '✓ ' : ''}{label}</p>
                <p className="text-xs text-slate-600">{hint}</p>
              </li>
            );
          })}
        </ol>
      </section>

      {countdown && <p className="mt-6 inline-block rounded-lg bg-rose-100 px-4 py-2 font-semibold text-rose-800">Bayar sebelum: {countdown}</p>}

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6" aria-labelledby="detail-title">
          <h2 id="detail-title" className="font-bold">Rincian Pembayaran</h2>
          <dl className="mt-4 space-y-3 text-sm">
            {summary?.programName && <div className="flex justify-between gap-4"><dt>Program</dt><dd className="text-right font-medium">{summary.programName}</dd></div>}
            {summary?.itemLabel && <div className="flex justify-between gap-4"><dt>Paket</dt><dd className="text-right font-medium">{summary.itemLabel}</dd></div>}
            <div className="flex justify-between gap-4"><dt>Biaya layanan</dt><dd>{money.format(0)}</dd></div>
            <div className="flex justify-between gap-4 border-t border-slate-200 pt-3 text-base"><dt className="font-bold">Total Pembayaran</dt><dd className="font-extrabold">{money.format(payment.amount)}</dd></div>
          </dl>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6" aria-labelledby="method-title">
          <h2 id="method-title" className="sr-only">Cara pembayaran</h2>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4"><dt>Metode Pembayaran</dt><dd className="font-bold">{names[payment.method]}</dd></div>
            <div className="flex justify-between gap-4"><dt>Nomor Invoice</dt><dd className="font-mono font-semibold">E17-{payment.orderId.slice(0, 8).toUpperCase()}</dd></div>
            <div className="flex justify-between gap-4"><dt>Status Pembayaran</dt>
              <dd><span className={`rounded px-2 py-0.5 text-xs font-bold ${payment.status === 'paid' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{payment.status === 'paid' ? 'LUNAS' : 'BELUM DIBAYAR'}</span></dd></div>
          </dl>

          {instructions?.method === 'bni_va' && (
            <div className="mt-5 space-y-2">
              <p className="text-sm">Nomor Virtual Account BNI:</p>
              <p className="select-all break-all rounded-lg bg-slate-100 px-3 py-2 font-mono text-xl font-bold tracking-wider">{instructions.vaNumber}</p>
              <Button type="button" className="min-h-11" onClick={() => copyVa(instructions.vaNumber)}>Salin nomor VA</Button>
              <p role="status" className="text-sm text-slate-700">{copyMessage}</p>
            </div>
          )}
          {instructions && instructions.method !== 'bni_va' && (
            <div className="mt-5 space-y-3">
              {instructions.method === 'gopay' && instructions.appUrl && (
                <a href={instructions.appUrl} rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-slate-900 px-4 font-semibold text-white">Buka GoPay</a>
              )}
              <p className="text-sm">{instructions.method === 'qris' ? 'Pindai dengan aplikasi yang mendukung QRIS.' : 'Kamu juga bisa memindai QR ini dengan GoPay.'}</p>
              {/* This provider-generated, order-specific image should not pass through the Next image cache. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={instructions.qrUrl} alt={`Kode QR pembayaran ${names[payment.method]}`} width={224} height={224} referrerPolicy="no-referrer" className="h-auto max-w-full rounded-lg border border-slate-200 bg-white p-2" />
              <a href={instructions.qrUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg bg-amber-400 px-4 font-semibold text-slate-900">Buka gambar QR untuk disimpan</a>
            </div>
          )}
          {payment.status === 'pending' && !instructions && <p className="mt-4 text-sm">Sedang memuat instruksi pembayaran… Jangan membuat pesanan baru.</p>}

          {payment.status === 'pending' && <div className="mt-5">
            <Button type="button" variant="outline" className="min-h-11" disabled={checking} onClick={() => checkStatus()}>
              {checking ? 'Memeriksa status…' : 'Cek status pembayaran'}
            </Button>
            <p role="status" className="mt-1 text-sm text-slate-700">{checkMessage}</p>
          </div>}
          <Link href="/pembeli/kelas-saya" className={`mt-5 inline-flex min-h-11 items-center font-semibold ${payment.status === 'paid' ? 'rounded-lg bg-emerald-600 px-4 text-white' : 'underline'}`}>
            {payment.status === 'paid' ? 'Buka Kelas Saya' : 'Lihat pesanan saya'}
          </Link>
        </section>
      </div>
    </main>
  );
}

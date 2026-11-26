'use client';

import React from 'react';
import {
  BadgeCheck, Check, CircleX, Copy, Download, FlaskConical, Hourglass, LoaderCircle,
  ReceiptText, ShieldAlert, Timer, Wallet, CircleCheck, Clock,
} from 'lucide-react';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { reconcileOwnedMidtransCorePaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import type { MidtransCorePaymentDTO } from '@/lib/payments/midtrans-checkout.server';
import { MIDTRANS_CORE_METHOD_LABELS as names } from '@/lib/payments/midtrans-presentation';

const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const deadlineFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
const banners = {
  pending: ['Menunggu pembayaran', 'Selesaikan pembayaran dengan metode yang kamu pilih. Status akan diperbarui otomatis.'],
  paid: ['Transaksi selesai', 'Pembayaran tercatat. Materi sudah bisa dibuka di Kelas Saya.'],
  needs_review: ['Pembayaran perlu diperiksa', 'Admin sedang memeriksa pembayaran ini. Jangan membayar ulang.'],
  cancelled: ['Pesanan dibatalkan', 'Tagihan ini sudah tidak bisa dibayar.'],
  expired: ['Tagihan kedaluwarsa', 'Batas waktu pembayaran sudah lewat. Buat pesanan baru jika masih ingin membeli.'],
} as const;
// Presentation only: banner colour and icon per status.
const tones = {
  pending: { band: 'bg-[var(--color-signal)]', badge: 'bg-[var(--color-ink)] text-[var(--color-signal)]', Icon: Clock },
  paid: { band: 'bg-[var(--color-mint)]', badge: 'bg-[var(--color-ink)] text-[var(--color-mint)]', Icon: CircleCheck },
  needs_review: { band: 'bg-[var(--color-butter)]', badge: 'bg-[var(--color-ink)] text-[var(--color-butter)]', Icon: ShieldAlert },
  cancelled: { band: 'bg-rose-50 ring-1 ring-inset ring-rose-200', badge: 'bg-white text-rose-700 ring-1 ring-rose-200', Icon: CircleX },
  expired: { band: 'bg-rose-50 ring-1 ring-inset ring-rose-200', badge: 'bg-white text-rose-700 ring-1 ring-rose-200', Icon: CircleX },
} as const;
const steps = [
  ['created', 'Transaksi Dibuat', 'Pesanan berhasil dibuat', ReceiptText],
  ['payment', 'Pembayaran', 'Silakan lakukan pembayaran', Wallet],
  ['processing', 'Sedang Diproses', 'Pembayaran sedang diverifikasi', Hourglass],
  ['done', 'Transaksi Selesai', 'Akses materi sudah aktif', BadgeCheck],
] as const;
const currentStep = { pending: 1, needs_review: 2, paid: 3, cancelled: -1, expired: -1 } as const;
const POLL_MS = 5000, RECOVER_MS = 2000, MAX_POLLS = 180;

function secondsLeft(expiresAt: string | null, now: number) {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  return Number.isFinite(end) ? Math.max(0, Math.floor((end - now) / 1000)) : null;
}
const clockParts = (s: number) => [
  [Math.floor(s / 3600), 'jam'], [Math.floor((s % 3600) / 60), 'menit'], [s % 60, 'detik'],
] as const;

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
  const left = payment.status === 'pending' ? secondsLeft(payment.expiresAt, now) : null;
  const countdown = left === null ? null : clockParts(left);
  const autoChecking = payment.status === 'pending' && polls < MAX_POLLS;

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
      setCheckMessage(status === 'pending' && !silent ? 'Pembayaran belum diterima.' : '');
    } catch {
      setCheckMessage('Status belum dapat diverifikasi. Jangan bayar ulang.');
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

  // Check at once when the buyer returns to this tab.
  React.useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void checkStatus(true); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payment.status]);

  React.useEffect(() => {
    if (left === null) return;
    // At the deadline, ask Midtrans immediately so an expired bill is shown without waiting.
    if (left === 0) { void checkStatus(true); return; }
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left]);

  async function copyVa(number: string) {
    try {
      await navigator.clipboard.writeText(number);
      setCopyMessage('Nomor VA disalin.');
    } catch {
      setCopyMessage('Tidak bisa menyalin otomatis. Pilih nomor VA untuk menyalinnya.');
    }
  }

  const [title, subtitle] = banners[payment.status];
  const tone = tones[payment.status];
  const deadline = payment.expiresAt && Number.isFinite(Date.parse(payment.expiresAt)) ? deadlineFormat.format(new Date(payment.expiresAt)) : null;
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-ink)] focus-visible:ring-offset-2';
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 text-[var(--color-ink)] sm:px-6 sm:py-12">
      {/* Status banner */}
      <section aria-labelledby="status-title" className={`relative overflow-hidden rounded-[28px] px-6 py-9 sm:px-10 sm:py-12 ${tone.band}`}>
        <p className="relative inline-flex items-center gap-2 rounded-full bg-[var(--color-ink)] px-3 py-1.5 text-xs font-bold text-white">
          <FlaskConical className="h-3.5 w-3.5 text-[var(--color-signal-soft)]" aria-hidden="true" />
          Midtrans Sandbox · uji coba, bukan pembayaran sungguhan
        </p>
        <div className="relative mt-6 flex items-start gap-4 sm:gap-6">
          <span className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl sm:h-16 sm:w-16 ${tone.badge}`} aria-hidden="true">
            <tone.Icon className="h-7 w-7 sm:h-8 sm:w-8" strokeWidth={2.25} />
          </span>
          <div role="status" aria-atomic="true" className="min-w-0">
            <h1 id="status-title" className="font-display text-[30px] font-black uppercase italic leading-[1] tracking-tight sm:text-[44px]">{title}</h1>
            <p className="mt-3 max-w-xl text-[15px] font-medium leading-relaxed sm:text-base">{subtitle}</p>
          </div>
        </div>
      </section>

      {/* Four-step progress */}
      <section className="mt-10" aria-labelledby="progress-title">
        <h2 id="progress-title" className="font-display text-lg font-black uppercase italic tracking-tight">Progres Transaksi</h2>
        <ol className="mt-5 grid sm:grid-cols-4">
          {steps.map(([key, label, hint, Icon], i) => {
            const done = step >= 0 && (i < step || (payment.status === 'paid' && i === step));
            const current = i === step && !done;
            const lineDone = step >= 0 && i < step;
            return (
              <li key={key} data-step={key} aria-current={i === step ? 'step' : undefined}
                className="relative flex gap-4 pb-6 last:pb-0 sm:flex-col sm:gap-3 sm:pb-0 sm:pr-4">
                {i < steps.length - 1 && (
                  <span aria-hidden="true" className={`absolute left-5 top-11 bottom-1 w-0.5 -translate-x-1/2 sm:left-12 sm:right-1 sm:top-5 sm:bottom-auto sm:h-0.5 sm:w-auto sm:translate-x-0 ${lineDone ? 'bg-[var(--color-ink)]' : 'bg-[var(--color-cream-line)]'}`} />
                )}
                <span aria-hidden="true" className={`relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  done ? 'bg-[var(--color-ink)] text-[var(--color-mint)]'
                    : current ? 'bg-[var(--color-signal)] text-[var(--color-ink)] ring-4 ring-[var(--color-butter)]'
                      : 'border-2 border-[var(--color-cream-line)] bg-white text-[var(--color-muted)]'}`}>
                  {done ? <Check className="h-5 w-5" strokeWidth={3} /> : <Icon className="h-5 w-5" />}
                </span>
                <div className="min-w-0 pt-1 sm:pt-0">
                  <p className={`font-bold ${done || current ? 'text-[var(--color-ink)]' : 'text-[var(--color-muted)]'}`}>
                    {label}{done && <span className="sr-only"> (selesai)</span>}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--color-muted)]">{hint}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {countdown && (
        <div className="mt-8 flex flex-col gap-3 rounded-2xl bg-[var(--color-ink)] px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Timer className="h-4 w-4 shrink-0 text-[var(--color-signal-soft)]" aria-hidden="true" />
            <span>Bayar sebelum{deadline && <> <time dateTime={payment.expiresAt ?? undefined} suppressHydrationWarning>{deadline}</time></>}</span>
          </p>
          {/* The ticking clock is visual only; the deadline above is what screen readers hear. */}
          <div aria-hidden="true" className="flex items-end gap-2 font-mono" suppressHydrationWarning>
            {countdown.map(([value, unit], idx) => (
              <React.Fragment key={unit}>
                {idx > 0 && <span className="pb-4 text-xl font-bold text-white/50">:</span>}
                <span className="flex flex-col items-center">
                  <span className="min-w-[2.75rem] rounded-lg bg-white/10 px-2 py-1 text-center text-2xl font-bold tabular-nums text-[var(--color-signal-soft)]">{String(value).padStart(2, '0')}</span>
                  <span className="mt-1 font-sans text-[11px] font-medium text-white/80">{unit}</span>
                </span>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className="rounded-[28px] border border-[var(--color-cream-line)] bg-white p-6 sm:p-8" aria-labelledby="detail-title">
          <h2 id="detail-title" className="font-display text-lg font-black uppercase italic tracking-tight">Rincian Pembayaran</h2>
          <dl className="mt-5 space-y-3 text-sm">
            {summary?.programName && <div className="flex justify-between gap-4"><dt className="text-[var(--color-muted)]">Program</dt><dd className="text-right font-semibold">{summary.programName}</dd></div>}
            {summary?.itemLabel && <div className="flex justify-between gap-4"><dt className="text-[var(--color-muted)]">Paket</dt><dd className="text-right font-semibold">{summary.itemLabel}</dd></div>}
            <div className="flex justify-between gap-4"><dt className="text-[var(--color-muted)]">Biaya layanan</dt><dd className="font-mono">{money.format(0)}</dd></div>
            <div className="!mt-5 flex items-end justify-between gap-4 border-t-2 border-dashed border-[var(--color-cream-line)] pt-5">
              <dt className="font-bold">Total Pembayaran</dt>
              <dd className="font-mono text-2xl font-extrabold tracking-tight">{money.format(payment.amount)}</dd>
            </div>
          </dl>
        </section>

        <section className="rounded-[28px] border border-[var(--color-cream-line)] bg-white p-6 shadow-[var(--shadow-btn)] sm:p-8" aria-labelledby="method-title">
          <h2 id="method-title" className="sr-only">Cara pembayaran</h2>
          <dl className="grid gap-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><dt className="text-[var(--color-muted)]">Metode Pembayaran</dt><dd className="font-bold">{names[payment.method]}</dd></div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><dt className="text-[var(--color-muted)]">Nomor Invoice</dt><dd className="font-mono font-semibold">E17-{payment.orderId.slice(0, 8).toUpperCase()}</dd></div>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"><dt className="text-[var(--color-muted)]">Status Pembayaran</dt>
              <dd><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${payment.status === 'paid' ? 'bg-[var(--color-mint)] text-[var(--color-ink)]' : 'bg-rose-50 text-rose-800 ring-1 ring-rose-200'}`}>{payment.status === 'paid' ? 'LUNAS' : 'BELUM DIBAYAR'}</span></dd></div>
          </dl>

          {instructions?.method === 'bni_va' && (
            <div className="mt-6 border-t border-[var(--color-cream-line)] pt-6">
              <p className="text-sm font-semibold">Nomor Virtual Account BNI:</p>
              <p className="mt-2 select-all break-all rounded-2xl bg-[var(--color-paper)] px-4 py-4 font-mono text-xl font-bold tracking-wide min-[400px]:text-2xl sm:text-3xl sm:tracking-wider">{instructions.vaNumber}</p>
              <Button type="button" className={`mt-3 min-h-12 w-full rounded-full bg-[var(--color-ink)] px-6 font-bold text-white hover:bg-[var(--color-ink-2)] sm:w-auto ${focusRing}`} onClick={() => copyVa(instructions.vaNumber)}>
                <Copy className="h-4 w-4" aria-hidden="true" /> Salin nomor VA
              </Button>
              <p role="status" className="mt-2 min-h-5 text-sm text-[var(--color-ink-2)]">{copyMessage}</p>
            </div>
          )}
          {instructions && instructions.method !== 'bni_va' && (
            <div className="mt-6 flex flex-col items-center border-t border-[var(--color-cream-line)] pt-6 text-center">
              {instructions.method === 'gopay' && instructions.appUrl && (
                <a href={instructions.appUrl} rel="noreferrer" className={`mb-4 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--color-ink)] px-6 font-bold text-white hover:bg-[var(--color-ink-2)] ${focusRing}`}>Buka GoPay</a>
              )}
              <p className="text-sm text-[var(--color-ink-2)]">{instructions.method === 'qris' ? 'Pindai dengan aplikasi yang mendukung QRIS.' : 'Kamu juga bisa memindai QR ini dengan GoPay.'}</p>
              <div className="mt-4 w-full max-w-[296px] rounded-3xl border-2 border-[var(--color-ink)] bg-white p-3">
                {/* This provider-generated, order-specific image should not pass through the Next image cache. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={instructions.qrUrl} alt={`Kode QR pembayaran ${names[payment.method]}`} width={272} height={272} referrerPolicy="no-referrer" className="aspect-square h-auto w-full rounded-xl" />
              </div>
              <a href={instructions.qrUrl} target="_blank" rel="noreferrer" className={`mt-4 inline-flex min-h-12 w-full max-w-[340px] items-center justify-center gap-2 rounded-full bg-[var(--color-signal)] px-5 py-2 text-sm font-bold text-[var(--color-ink)] shadow-[var(--shadow-gold)] transition-colors hover:bg-[var(--color-signal-hover)] ${focusRing}`}>
                <Download className="h-4 w-4" aria-hidden="true" /> Buka gambar QR untuk disimpan
              </a>
              <p className="mt-2 text-xs text-[var(--color-muted)]">Jika gambar tidak bisa dibuka, ambil tangkapan layar kode QR ini.</p>
            </div>
          )}
          {payment.status === 'pending' && !instructions && (
            <p className="mt-6 flex items-center gap-2 border-t border-[var(--color-cream-line)] pt-6 text-sm">
              <LoaderCircle className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Sedang memuat instruksi pembayaran… Jangan membuat pesanan baru.
            </p>
          )}

          {payment.status === 'pending' && <div className="mt-6">
            {autoChecking ? (
              <p className="flex items-start gap-2 rounded-xl bg-[var(--color-paper)] px-3 py-2.5 text-xs leading-relaxed text-[var(--color-ink-2)]">
                <span className="relative mt-1 flex h-2 w-2 shrink-0" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                Status diperbarui otomatis. Halaman ini berubah sendiri setelah pembayaran diterima.
              </p>
            ) : (
              <Button type="button" variant="outline" className={`min-h-12 w-full rounded-full border-2 border-[var(--color-ink)] font-bold sm:w-auto ${focusRing}`} disabled={checking} onClick={() => checkStatus()}>
                {checking ? 'Memeriksa status…' : 'Cek status pembayaran'}
              </Button>
            )}
            <p role="status" className="mt-1 text-sm text-[var(--color-ink-2)]">{checkMessage}</p>
          </div>}
          <Link href="/pembeli/kelas-saya" className={`mt-5 inline-flex min-h-12 items-center rounded-full font-bold ${focusRing} ${payment.status === 'paid' ? 'w-full justify-center bg-[var(--color-ink)] px-6 text-white hover:bg-[var(--color-ink-2)]' : 'px-1 text-[var(--color-ink)] underline underline-offset-4'}`}>
            {payment.status === 'paid' ? 'Buka Kelas Saya' : 'Lihat pesanan saya'}
          </Link>
        </section>
      </div>
    </main>
  );
}

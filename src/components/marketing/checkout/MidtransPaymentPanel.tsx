"use client";

import { initialOwnerContext } from '@/lib/initial-owner-context';
import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { cancelMidtransCheckoutAction, reconcileMidtransPaymentAction } from '@/app/[locale]/(marketing)/checkout/actions';
import { createClient } from '@/utils/supabase/client';
import { formatPrice } from '@/components/marketing/data/marketing-data';
import type { MidtransPaymentDTO } from '@/lib/payments/midtrans-checkout';
import {
  isMidtransPaymentClosed, isMidtransPaymentFor, midtransPaymentMessage, midtransReviewMessage, safeMidtransRedirect,
  midtransCancelMessage,
} from '@/lib/payments/midtrans-presentation';
import { Button } from '@/components/ui/button';

/** Only explicit public DTO accepted. No notes, environment flags or SDK globals.
 * Use validated Sandbox redirect rather than trusting shared window.snap across accounts.
 */
export function MidtransPaymentPanel({ payment }: { payment: MidtransPaymentDTO }) {
  const t = useTranslations('Payment');
  const locale = useLocale();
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
      } else setError(t('err_status_check'));
    } catch {
      if (active.current === context) setError(t("err_status_admin"));
    } finally {
      if (active.current === context) { lock.current = false; setBusy(false); }
    }
  };
  const canCancel = isMidtransPaymentFor(current, payment.orderId, payment.programId) &&
    current.paymentState === 'awaiting_payment' && current.materialState === 'unavailable' && current.reviewReason === null;
  const cancel = async () => {
    if (!canCancel || !identityReady || invalidated || lock.current || cancelHold.current || active.current !== context) return;
    if (!window.confirm(t("confirm_cancel_short"))) return;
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
  if (invalidated) return <p role="alert">{t("session_changed_owner")}</p>;
  if (!identityReady) return <p role="status">{t("verifying_owner")}</p>;
  const redirect = busy || cancelState !== null ? null : safeMidtransRedirect(current);
  let status = midtransPaymentMessage(current, locale);
  if (cancelState === 'cancelled' && isMidtransPaymentClosed(current)) {
    status = t("midtrans_cancelled");
  } else if (current.paymentState === 'awaiting_payment' && !current.reviewReason) {
    if (cancelState === 'pending') status = midtransCancelMessage('pending', locale);
    else if (cancelState === 'review') status = midtransCancelMessage('review', locale);
    else if (cancelState) status = midtransCancelMessage('unknown', locale);
  }
  return <section className="max-w-2xl mx-auto bg-white rounded-2xl border p-8 space-y-4">
    <h1 className="text-2xl font-bold">{t("snap_title")}</h1>
    <p role="status">{status}</p>
    {current.reviewReason && <p role="alert">{midtransReviewMessage(current.reviewReason, locale)}</p>}
    <dl>
      <dt>{t("catalog_price")}</dt><dd>{formatPrice(current.pricing.catalogAmount)}</dd>
      <dt>{t("validated_credit")}</dt><dd>{formatPrice(current.pricing.creditAmount)}</dd>
      <dt>{t("stored_total")}</dt><dd>{formatPrice(current.amount)}</dd>
      <dt>{t("price_rule")}</dt><dd>{current.pricing.ruleVersion}</dd>
    </dl>
    {redirect && <div className="space-y-2">
      <p className="text-sm text-slate-600">{t("snap_method_note")}</p>
      <a href={redirect} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center justify-center whitespace-nowrap rounded-md bg-e17-primary px-4 py-2 text-sm font-bold text-slate-900 shadow-sm transition-colors duration-200 hover:bg-e17-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e17-navy focus-visible:ring-offset-2 active:scale-[0.98]" onClick={event => {
        if (active.current !== context || invalidated || lock.current || cancelHold.current || !safeMidtransRedirect(current)) event.preventDefault();
      }}>{t("snap_continue")}</a>
    </div>}
    {current.canReconcile && <Button onClick={check} disabled={busy}>{busy ? t('processing') : t('check_payment_status')}</Button>}
    {canCancel && cancelState === null && <Button type="button" variant="outline" onClick={cancel} disabled={busy}>{t("cancel_this_order")}</Button>}
    {error && <p role="alert">{error}</p>}
    <Link href="/pembeli/kelas-saya">{t("check_my_classes")}</Link>
  </section>;
}

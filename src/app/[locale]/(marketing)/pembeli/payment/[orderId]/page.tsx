"use client";

import { initialOwnerContext } from '@/lib/initial-owner-context';
import React from "react";
import { useTranslations } from "next-intl";
import { createClient } from '@/utils/supabase/client';
import { Link } from "@/i18n/routing";
import { resolveManualPaymentAccount, isManualCheckoutMethod, getCheckoutPaymentState } from "@/lib/checkout-flow";
import { isValidUuid } from "@/lib/modular-checkout";
import { canonicalPaymentProvider } from '@/lib/payments/checkout-routing';
import { MidtransPaymentPanel } from '@/components/marketing/checkout/MidtransPaymentPanel';
import { MidtransCorePaymentPanel } from '@/components/marketing/checkout/MidtransCorePaymentPanel';
import { CheckCircle, Building, Wallet, Upload, Loader2, Copy, Clock, XCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getCheckoutPaymentAccounts,
  uploadPaymentProof,
  getOrderForPayment,
  cancelCheckoutOrder,
  type PaymentAccount,
} from "@/app/(lms)/(dashboard)/admin/marketing/actions";

export default function PaymentWaitingPage({ params }: { params: Promise<{ orderId: string }> }) {
  const unwrappedParams = React.use(params);
  const t = useTranslations("Payment");
  const orderId = unwrappedParams.orderId;

  const [order, setOrder] = React.useState<any>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [paymentAccounts, setPaymentAccounts] = React.useState<PaymentAccount[]>([]);
  const [proofFile, setProofFile] = React.useState<File | null>(null);
  const [isUploading, setIsUploading] = React.useState(false);
  const [isCancelling, setIsCancelling] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = React.useState(false);
  const [copiedField, setCopiedField] = React.useState<string | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const authEpoch = React.useRef(0);
  const authInvalid = React.useRef(false);
  const operations = React.useRef(new Map<string, { kind: 'upload' | 'cancel' }>());
  const selectedAccount = resolveManualPaymentAccount(order, paymentAccounts);
  const paymentState = getCheckoutPaymentState(order);
  const routeOrderId = typeof orderId === 'string' ? orderId.toLowerCase() : '';
  const paymentToken = React.useMemo(() => ({ orderId: routeOrderId }), [routeOrderId, order?.id, order?.status, order?.amount, order?.payment_method, proofFile, selectedAccount?.id]);
  const activePayment = React.useRef<typeof paymentToken | null>(null);
  React.useLayoutEffect(() => {
    activePayment.current = authInvalid.current ? null : paymentToken;
    return () => { activePayment.current = null; };
  }, [paymentToken]);
  const isCurrentPayment = () => !authInvalid.current && activePayment.current === paymentToken && order?.id === routeOrderId;

  const handleCancelOrder = async () => {
    if (!isCurrentPayment() || !order || operations.current.has(order.id) || order.status !== 'pending') return;
    if (!window.confirm(t("confirm_cancel"))) return;
    const target = order.id;
    const request = { kind: 'cancel' as const };
    operations.current.set(target, request);
    setIsCancelling(true);
    try {
      const res = await cancelCheckoutOrder(target);
      if (!isCurrentPayment()) return;
      if (res?.success === true) setOrder((prev: any) => prev?.id === target ? ({ ...prev, status: 'cancelled' }) : prev);
      else setLoadError(t("err_cancel_uncertain"));
    } catch {
      if (isCurrentPayment()) setLoadError(t("err_cancel_uncertain"));
    } finally {
      if (operations.current.get(target) === request) {
        operations.current.delete(target);
        if (activePayment.current?.orderId === target) setIsCancelling(false);
      }
    }
  };

  React.useEffect(() => {
    let cancelled = false;
    const epoch = ++authEpoch.current;
    const client = createClient();
    let ownerId: string | null = null;
    const clear = () => {
      ++authEpoch.current; authInvalid.current = true; activePayment.current = null;
      setOrder(null); setPaymentAccounts([]); setProofFile(null); setUploadSuccess(false);
      setUploadError(null); setCopiedField(null); setIsUploading(false); setIsCancelling(false);
      setIsLoading(false); setLoadError(t("err_session_changed"));
    };
    const identity = initialOwnerContext(clear);
    const subscription = client.auth.onAuthStateChange(identity.event);
    const current = () => !cancelled && authEpoch.current === epoch;
    setIsLoading(true);
    setOrder(null);
    setLoadError(null);
    setPaymentAccounts([]);
    setProofFile(null);
    setIsUploading(operations.current.get(routeOrderId)?.kind === 'upload');
    setIsCancelling(operations.current.get(routeOrderId)?.kind === 'cancel');
    setUploadSuccess(false);
    setUploadError(null);
    const fetchOrder = async () => {
      try {
        if (!isValidUuid(orderId)) throw new Error("Invalid order");
        const auth = await client.auth.getUser();
        if (!current()) return;
        if (!identity.resolve(auth.error ? null : auth.data?.user?.id || null)) return;
        if (auth.error !== null || !isValidUuid(auth.data?.user?.id)) throw Error('Unavailable owner');
        ownerId = auth.data.user.id;
        authInvalid.current = false;
        const result = await getOrderForPayment(orderId);
        if (!current()) return;
        if (!result || result.success !== true || !result.order || result.order.id !== orderId.toLowerCase()
          || typeof result.order.status !== "string" || typeof result.order.payment_method !== "string"
          || typeof result.order.amount !== "number" || !Number.isSafeInteger(result.order.amount) || result.order.amount < 0) throw new Error("Unavailable order");
        if (isManualCheckoutMethod(result.order.payment_method) && ["pending", "rejected"].includes(result.order.status)) {
          const result = await getCheckoutPaymentAccounts();
          if (!result || result.success !== true || !Array.isArray(result.accounts)) throw new Error("Unavailable accounts");
          if (current()) setPaymentAccounts(result.accounts);
        }
        if (current()) setOrder(result.order);
      } catch {
        if (current()) setLoadError(t("err_details_unverified"));
      } finally {
        if (current()) setIsLoading(false);
      }
    };
    void fetchOrder();
    return () => { cancelled = true; ++authEpoch.current; subscription.data.subscription.unsubscribe(); };
  }, [orderId, routeOrderId]);

  if (isLoading || (order && order.id !== orderId.toLowerCase())) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--color-ink)] mb-4" />
        <p className="text-[var(--color-muted)]">{t("loading")}</p>
      </div>
    );
  }

  if (loadError) {
    return <div className="max-w-xl mx-auto p-8 text-center"><p role="alert">{loadError}</p><Link href="/pembeli/kelas-saya" className="underline">{t("check_orders")}</Link></div>;
  }

  if (!order) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <h2 className="text-2xl font-bold text-slate-900 mb-4">{t("not_found")}</h2>
      </div>
    );
  }

  const provider = canonicalPaymentProvider(order);
  if (provider === 'midtrans') {
    const core = order.midtransCorePayment;
    if (core) {
      if (order.midtransPayment || core.orderId !== routeOrderId || core.programId !== order.program_id || core.status !== order.status || core.amount !== order.amount) {
        return <p role="alert">{t("invoice_unverified")}</p>;
      }
      return <MidtransCorePaymentPanel key={routeOrderId} payment={core} summary={{ programName: order.program_name, itemLabel: order.tier_label }} />;
    }
    return order.midtransPayment ? <div className="px-6 py-12"><MidtransPaymentPanel key={order.id} payment={order.midtransPayment} /></div>
      : <p role="alert">{t("invoice_unverified")}</p>;
  }
  if (provider === 'quarantined') return <p role="alert">{t("provider_unverified")}</p>;

  const handleCopy = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleUploadProof = async () => {
    if (!isCurrentPayment() || !proofFile || operations.current.has(order.id) || !selectedAccount || !["pending", "rejected"].includes(order.status)) return;
    const target = order.id;
    const request = { kind: 'upload' as const };
    operations.current.set(target, request);
    setIsUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('file', proofFile);
      const result = await uploadPaymentProof(target, formData);
      if (!isCurrentPayment()) return;
      if (result?.success !== true) {
        setUploadError(t("err_upload_uncertain"));
        return;
      }
      setUploadSuccess(true);
    } catch {
      if (isCurrentPayment()) setUploadError(t("err_upload_uncertain"));
    } finally {
      if (operations.current.get(target) === request) {
        operations.current.delete(target);
        if (activePayment.current?.orderId === target) setIsUploading(false);
      }
    }
  };

  if (paymentState === 'access_ready' || paymentState === 'access_review') {
    return (
      <div className="max-w-3xl mx-auto px-6 py-12 md:py-20 min-h-screen">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-lg text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="w-10 h-10 text-green-600" />
          </div>
          <h1 className="text-3xl font-extrabold text-slate-900 mb-4">
            {t("recorded_title")}
          </h1>
          <p className="text-slate-600 mb-8">
            {t("recorded_desc")}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/pembeli/kelas-saya" className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold py-3 px-8 rounded-xl transition-colors">
              {t("check_my_classes")}
            </Link>
            <Link href="/" className="inline-flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 px-8 rounded-xl transition-colors">
              {t("back_home")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (order.status === 'cancelled') {
    return (
      <div className="max-w-3xl mx-auto px-6 py-12 md:py-20 min-h-screen">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-lg text-center">
          <div className="w-20 h-20 bg-rose-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <XCircle className="w-10 h-10 text-rose-600" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 mb-2">
            {t("cancelled_title")}
          </h1>
          <p className="text-slate-600 mb-8 max-w-md mx-auto text-sm leading-relaxed">
            {t("cancelled_desc")}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link 
              href="/programs" 
              className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold py-3 px-6 rounded-xl transition-colors"
            >
              {t("see_other_programs")}
            </Link>
            <Link 
              href="/pembeli/kelas-saya" 
              className="inline-flex items-center justify-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 px-6 rounded-xl transition-colors"
            >
              {t("back_my_classes")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (order.status === 'refunded') {
    return (
      <div className="max-w-3xl mx-auto px-6 py-12 md:py-20 min-h-screen">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-lg text-center">
          <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <Wallet className="w-10 h-10 text-amber-600" />
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 mb-4">
            {t("refunded_title")}
          </h1>
          <p className="text-slate-600 mb-6">
            {t("refunded_desc")}
          </p>
          <div className="flex items-center justify-center gap-4">
            <a 
              href={`https://wa.me/6281399271717?text=${encodeURIComponent(t("wa_refund_message", { order: routeOrderId }))}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 bg-green-500 hover:bg-green-600 text-white font-semibold py-3 px-6 rounded-xl transition-colors"
            >
              {t("contact_admin_wa")}
            </a>
            <Link href="/" className="inline-flex items-center gap-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold py-3 px-6 rounded-xl transition-colors">
              {t("back_home")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (paymentState === 'expired' || paymentState === 'unknown' || !isManualCheckoutMethod(order.payment_method) || !selectedAccount) {
    const reason = paymentState === 'expired' ? t("reason_expired")
      : paymentState === 'unknown' ? t("reason_unknown")
      : !isManualCheckoutMethod(order.payment_method) ? t("reason_online")
      : t("reason_account");
    return <div className="max-w-xl mx-auto p-8 text-center"><h1 className="text-2xl font-bold mb-4">{t("needs_check_title")}</h1><p role="alert">{reason} {t("contact_if_paid")}</p><Link href="/pembeli/kelas-saya" className="underline">{t("check_orders")}</Link></div>;
  }

  return (
    <div className="max-w-3xl mx-auto px-6 py-12 md:py-20 min-h-screen">
      <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-lg">
        <div className="flex items-center justify-center mb-6">
          <div className="w-16 h-16 bg-[var(--color-signal)]/20 rounded-full flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-[var(--color-signal-hover)] animate-spin" />
          </div>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 text-center mb-2">
          {t("waiting_title")}
        </h1>
        <p className="text-slate-600 text-center mb-8">
          {order.status === 'rejected' || order.payment_proof_url
            ? t("waiting_rejected_desc")
            : t("waiting_desc")}
          {' '}{t("also_can")} <Link href="/" className="text-blue-600 font-semibold hover:underline">{t("back_home")}</Link>.
        </p>

        {order.status === 'rejected' ? (
          <div className="bg-rose-50 border-2 border-rose-300 rounded-xl p-5 mb-6 flex items-start gap-3.5 shadow-sm">
            <XCircle className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-bold text-rose-950 text-base">{t("rejected_title")}</p>
              <div className="mt-1.5 p-3 bg-white/80 rounded-lg border border-rose-200">
                <span className="font-semibold text-rose-900 text-xs uppercase tracking-wider block mb-0.5">{t("reject_reason_label")}</span>
                <p className="text-slate-800 font-medium italic">&ldquo;{order.rejected_reason || t("default_reject_reason")}&rdquo;</p>
              </div>
              <p className="text-rose-800 text-xs mt-2.5">
                {t("rejected_desc")}
              </p>
            </div>
          </div>
        ) : order.payment_proof_url ? (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 flex items-center gap-3">
            <CheckCircle className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="text-sm">
              <p className="font-bold text-amber-900">{t("proof_uploaded_title")}</p>
              <p className="text-amber-700">{t("proof_uploaded_desc")}</p>
            </div>
          </div>
        ) : null}

        {/* Persisted modular items snapshot breakdown */}
        {order.order_kind === 'modular' && Array.isArray(order.items) && order.items.length > 0 && (
          <div className="bg-slate-50 rounded-xl p-5 mb-6 border border-slate-200">
            <div className="flex items-center justify-between mb-3 border-b border-slate-200 pb-2">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                {t("module_breakdown", { count: order.items.length })}
              </h3>
              <span className="text-xs font-semibold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                {order.tier_label || t("self_paced_module")}
              </span>
            </div>
            <div className="space-y-2">
              {order.items.map((item: any) => (
                <div key={item.id || item.module_id} className="flex justify-between items-center text-sm py-1 border-b border-slate-100 last:border-0">
                  <span className="font-medium text-slate-800">{item.title}</span>
                  <span className="font-mono text-slate-600">
                    Rp {new Intl.NumberFormat('id-ID').format(item.price_idr)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {selectedAccount && (
          <div className="bg-slate-50 rounded-xl p-6 mb-6 border border-slate-200">
            <div className="flex items-center gap-2 mb-4">
              {selectedAccount.method_type === 'bank_transfer' ? (
                <Building className="w-5 h-5 text-slate-600" />
              ) : (
                <Wallet className="w-5 h-5 text-slate-600" />
              )}
              <h2 className="text-lg font-bold text-slate-900">{selectedAccount.provider_name}</h2>
            </div>
            
            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1 block">{t("account_number")}</label>
                <div className="flex items-center justify-between bg-white border border-slate-200 p-3 rounded-lg">
                  <span className="font-mono font-bold text-lg text-slate-800">{selectedAccount.account_number}</span>
                  <button 
                    onClick={() => handleCopy(selectedAccount.account_number, 'account')}
                    className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-lg transition-colors"
                    title={t("copy_account")}
                  >
                    {copiedField === 'account' ? <CheckCircle className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
              </div>
              
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1 block">{t("account_holder")}</label>
                <div className="flex items-center justify-between bg-white border border-slate-200 p-3 rounded-lg">
                  <span className="font-bold text-slate-700">{selectedAccount.account_holder}</span>
                  <button 
                    onClick={() => handleCopy(selectedAccount.account_holder, 'name')}
                    className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-lg transition-colors"
                    title={t("copy_holder")}
                  >
                    {copiedField === 'name' ? <CheckCircle className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1 block">{t("transfer_amount")}</label>
                <div className="flex items-center justify-between bg-white border border-slate-200 p-3 rounded-lg">
                  <span className="font-bold text-lg text-slate-900">
                    Rp {new Intl.NumberFormat('id-ID').format(order.amount)}
                  </span>
                  <button 
                    onClick={() => handleCopy(order.amount.toString(), 'amount')}
                    className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-50 rounded-lg transition-colors"
                    title={t("copy_amount")}
                  >
                    {copiedField === 'amount' ? <CheckCircle className="w-5 h-5 text-green-500" /> : <Copy className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {selectedAccount.instructions && (
                <div className="mt-4 p-4 bg-[var(--color-signal)]/10 border border-[var(--color-signal)]/20 rounded-lg text-sm text-[var(--color-signal-active)]">
                  <strong className="block mb-1">{t("extra_instructions")}</strong>
                  <p>{selectedAccount.instructions}</p>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 pt-6">
          <label className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-3">{t("upload_proof")}</label>

          {order.payment_proof_url && !uploadSuccess && (
            <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800">
              <div className="flex items-center gap-2 font-bold mb-1">
                <Clock className="w-5 h-5 text-amber-600" />
                {t("proof_uploaded_title")}
              </div>
              <p className="text-sm text-amber-700 mb-3">
                {t("proof_saved_desc")}
              </p>
              <Link
                href="/pembeli/kelas-saya"
                className="inline-flex items-center text-xs font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 px-3 py-1.5 rounded-lg transition-colors"
              >
                {t("check_my_classes_page")} &rarr;
              </Link>
            </div>
          )}
          
          {uploadSuccess ? (
            <div className="bg-green-50 border border-green-200 text-green-700 p-6 rounded-xl text-center">
              <CheckCircle className="w-8 h-8 mx-auto mb-2" />
              <p className="font-bold mb-1">{t("upload_success")}</p>
              <p className="text-sm opacity-80">{t("upload_success_desc")}</p>
              <Link href="/pembeli/kelas-saya" className="underline">{t("check_my_classes")}</Link>
            </div>
          ) : (
            <div className="space-y-4">
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                className="w-full border border-[var(--color-cream-line)] rounded-xl p-3 text-sm file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-[var(--color-ink)] file:text-white hover:file:bg-[var(--color-ink-2)]"
                disabled={isUploading}
              />
              <p className="text-xs text-slate-500">
                {order.payment_proof_url ? t("file_hint_replace") : t("file_hint")}
              </p>
              
              {uploadError && (
                <div className="bg-red-50 text-red-600 p-3 rounded-lg text-sm">
                  {uploadError}
                </div>
              )}

              <Button
                onClick={handleUploadProof}
                disabled={!proofFile || isUploading}
                className="w-full h-12 text-base font-bold bg-slate-900 hover:bg-slate-800 text-white rounded-xl flex items-center justify-center gap-2"
              >
                {isUploading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <Upload className="w-5 h-5" />
                    {order.payment_proof_url ? t("reupload_proof") : t("upload_proof")}
                  </>
                )}
              </Button>
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 mt-8 pt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <Link href="/pembeli/kelas-saya" className="text-sm font-semibold text-slate-600 hover:text-slate-900 hover:underline">
            &larr; {t("view_in_my_classes")}
          </Link>
          {order.status === 'pending' && <button
            type="button"
            onClick={handleCancelOrder}
            disabled={isCancelling || isUploading}
            className="inline-flex items-center gap-2 text-sm font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-3.5 py-2 rounded-xl transition-colors border border-rose-200 cursor-pointer disabled:opacity-50"
          >
            {isCancelling ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
            {t("cancel_this_order")}
          </button>}
        </div>
      </div>
    </div>
  );
}

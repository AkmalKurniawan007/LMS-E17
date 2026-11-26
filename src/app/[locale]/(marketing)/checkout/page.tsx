"use client";

import { initialOwnerContext } from '@/lib/initial-owner-context';
import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter, Link } from "@/i18n/routing";
import { formatPrice } from "@/components/marketing/data/marketing-data";
import {
  ShieldCheck,
  CheckCircle,
  ArrowLeft,
  Building,
  Wallet,
  Loader2,
  LogIn,
  Clock,
  XCircle,
  AlertCircle,
  QrCode,
  Landmark,
  Layers,
  ExternalLink,
  Edit3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createCheckoutOrder,
  getCheckoutPaymentAccounts,
  getUserPendingOrder,
  cancelCheckoutOrder,
  type PaymentAccount,
} from "@/app/(lms)/(dashboard)/admin/marketing/actions";
import { cancelMidtransCheckoutAction, createMidtransCheckoutAction, getMidtransCheckoutQuoteAction, getEnabledMidtransCoreMethodsAction, getMidtransCoreCheckoutQuoteAction, createMidtransCoreCheckoutAction } from '@/app/[locale]/(marketing)/checkout/actions';
import { isMidtransPaymentClosed, isMidtransPaymentFor, MIDTRANS_CANCEL_PENDING, MIDTRANS_CANCEL_REVIEW, MIDTRANS_CANCEL_UNKNOWN, MIDTRANS_CORE_METHOD_LABELS } from '@/lib/payments/midtrans-presentation';
import type { MidtransCoreMethod } from '@/lib/payments/midtrans-core-instructions.server';
import { createModularOrder } from "@/app/(lms)/(dashboard)/admin/marketing/modular-checkout-actions";
import { getPublicModulesAction } from "@/app/(lms)/(dashboard)/admin/marketing/module-actions";
import { parseCheckoutQuery, readCheckoutProgram, isCheckoutReadReceipt, isCheckoutCreated } from "@/lib/checkout-flow";
import { isValidUuid, type SafePublicModuleDTO } from "@/lib/module-commerce";
import {
  parseModuleSelectionParam,
  validateModuleSelectionAgainstCatalog,
  calculateSelectedModulesTotal,
} from "@/lib/module-selection";
import { createClient } from "@/utils/supabase/client";
import { useTranslations, useLocale } from "next-intl";

interface CheckoutTier {
  tier_type: string;
  label: string;
  price: number;
  original_price?: number;
  features?: string[];
  sort_order?: number;
}

interface CheckoutProgram {
  id: string;
  slug?: string;
  name: string;
  description?: string;
  price?: number;
  original_price?: number;
  tiers?: CheckoutTier[];
}

interface PendingOrder {
  id: string;
  program_id: string;
  program_name?: string;
  payment_proof_url?: string | null;
  amount?: number;
  status?: string;
}

interface UserPaidOrder {
  id: string;
  program_id: string;
  tier_type: string;
  amount: number;
  status: string;
}

const TIER_RANK: Record<string, number> = {
  junior: 1,
  self_paced: 1,
  expert: 2,
  mentoring: 2,
  complete: 3,
  bootcamp: 3,
};

// Presentation only: shared look for the payment method cards.
const methodCardClass = (selected: boolean) =>
  `grid min-h-[72px] cursor-pointer grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-2xl border-2 p-4 sm:grid-cols-[2.75rem_minmax(0,1fr)_auto_auto] sm:gap-x-4 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[var(--color-ink)] has-[:focus-visible]:ring-offset-2 ${
    selected
      ? "border-[var(--color-ink)] bg-[var(--color-butter)]/30 shadow-[var(--shadow-btn)]"
      : "border-[var(--color-cream-line)] bg-white hover:border-[var(--color-line-strong)]"
  }`;
const methodRadioClass = "col-start-3 row-span-2 row-start-1 h-5 w-5 shrink-0 cursor-pointer justify-self-end accent-[var(--color-ink)] sm:col-start-4 sm:row-span-1";

function CheckoutForm() {
  const t = useTranslations("Checkout");
  const locale = useLocale();
  const searchParams = useSearchParams();
  const router = useRouter();
  const checkoutQuery = parseCheckoutQuery(searchParams);
  const programSlug = checkoutQuery.program;
  const tierParam = checkoutQuery.tier;
  const modulesParam = checkoutQuery.modules;

  const [program, setProgram] = React.useState<CheckoutProgram | null>(null);
  const [isLoadingProgram, setIsLoadingProgram] = React.useState(true);
  const [isCheckingAuth, setIsCheckingAuth] = React.useState(true);
  const [isAuthenticated, setIsAuthenticated] = React.useState(false);
  const [existingPendingOrder, setExistingPendingOrder] = React.useState<PendingOrder | null>(null);
  const [isCancellingPending, setIsCancellingPending] = React.useState(false);
  const [midtransQuote, setMidtransQuote] = React.useState<import('@/lib/payments/midtrans-checkout').MidtransQuoteDTO | null>(null);
  const [quoteConsent, setQuoteConsent] = React.useState('');
  const [ownerId, setOwnerId] = React.useState('');
  const authReadEpoch = React.useRef(0);
  const authReadOwner = React.useRef<string | null>(null);
  const authIdentity = React.useRef<ReturnType<typeof initialOwnerContext> | null>(null);
  const [userPaidOrders, setUserPaidOrders] = React.useState<UserPaidOrder[]>([]);

  const [selectedTierType, setSelectedTierType] = React.useState<string>(tierParam || "complete");
  const [paymentAccounts, setPaymentAccounts] = React.useState<PaymentAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = React.useState<string>("");
  const [paymentMethodType, setPaymentMethodType] = React.useState<"manual_transfer" | "midtrans" | MidtransCoreMethod>("manual_transfer");
  const [coreMethods, setCoreMethods] = React.useState<MidtransCoreMethod[]>([]);
  const [coreQuote, setCoreQuote] = React.useState<{ key: string; amount: number; creditAmount: number; quoteHash: string } | null>(null);
  const [programModules, setProgramModules] = React.useState<SafePublicModuleDTO[]>([]);
  const [modulesError, setModulesError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [loadedCatalogProgramId, setLoadedCatalogProgramId] = React.useState<string | null>(null);
  const [manualAccountsError, setManualAccountsError] = React.useState('');

  const [loadError, setLoadError] = React.useState("");
  const [checkoutUncertain, setCheckoutUncertain] = React.useState(false);
  const [checkoutCompleted, setCheckoutCompleted] = React.useState(false);
  const submitLock = React.useRef(false);
  const queryKey = JSON.stringify([programSlug, tierParam, modulesParam, checkoutQuery.invalidSelection]);
  const [settledQueryKey, setSettledQueryKey] = React.useState(queryKey);
  const [accountsLoading, setAccountsLoading] = React.useState(true);
  const isQueryCurrent = settledQueryKey === queryKey;
  const isProgramCurrent = !!(program && programSlug && (program.slug === programSlug || program.id === programSlug.toLowerCase()));

  // Stable only within this mounted form. Cross-tab/refresh idempotency requires the DB contract.
  const requestKeyRef = React.useRef<string>("");
  React.useEffect(() => {
    if (!requestKeyRef.current) {
      requestKeyRef.current = `req_${window.crypto.randomUUID()}`;
    }
  }, []);

  // An acknowledged empty catalog is loaded too; length is not a request status.
  const isLoadingModules =
    isLoadingProgram ||
    (Boolean(program?.id && isValidUuid(program.id)) &&
      loadedCatalogProgramId !== program?.id);

  // Public, active DB catalog only. Failed reads never become static program/pricing authority.
  React.useEffect(() => {
    let cancelled = false;
    setIsLoadingProgram(true);
    setProgram(null);
    setProgramModules([]);
    setLoadedCatalogProgramId(null);
    setModulesError(null);
    const fetchProgram = async () => {
      try {
        if (!programSlug) return;
        const supabase = createClient();
        const fields = "id,slug,name,description,is_active,tiers:marketing_program_tiers(tier_type,label,price,original_price,features,is_active)";
        let receipt = await supabase.from("marketing_programs").select(fields).eq("is_active", true).eq("slug", programSlug).maybeSingle();
        if (isCheckoutReadReceipt(receipt) && receipt.data === null && isValidUuid(programSlug)) {
          receipt = await supabase.from("marketing_programs").select(fields).eq("is_active", true).eq("id", programSlug).maybeSingle();
        }
        if (cancelled) return;
        const fresh = readCheckoutProgram(receipt);
        if (fresh && (fresh.slug === programSlug || fresh.id === programSlug.toLowerCase())) setProgram(fresh);
      } catch {
        // Same unavailable/not-found surface, no raw provider data or stale program retained.
      } finally {
        if (!cancelled) setIsLoadingProgram(false);
      }
    };
    void fetchProgram();
    return () => { cancelled = true; };
  }, [programSlug]);
  React.useEffect(() => {
    setSelectedTierType(tierParam);
    setSettledQueryKey(queryKey);
  }, [tierParam, programSlug, queryKey]);

  // Fresh identity and checked own-order reads; read failures are not empty ownership.
  React.useEffect(() => {
    let cancelled = false;
    const epoch = ++authReadEpoch.current;
    const current = () => !cancelled && epoch === authReadEpoch.current;
    const checkAuth = async () => {
      try {
        const supabase = createClient();
        const auth = await supabase.auth.getUser();
        if (!auth || auth.error !== null || !auth.data || (auth.data.user !== null && !isValidUuid(auth.data.user?.id))) throw new Error("Unavailable identity");
        if (!current()) return;
        if (!authIdentity.current?.resolve(auth.error ? null : auth.data?.user?.id || null)) return;
        const user = auth.data.user;
        authReadOwner.current = user?.id || null;
        setIsAuthenticated(!!user);
        setOwnerId(user?.id || '');
        if (!user) return;
        const pending = await getUserPendingOrder();
        if (!current()) return;
        if (!pending || pending.success !== true) throw new Error("Unavailable pending orders");
        const paid = await supabase.from("checkout_orders")
          .select("id, program_id, tier_type, amount, status, order_kind").eq("user_id", user.id).in("status", ["confirmed", "paid"]);
        if (!current()) return;
        if (!isCheckoutReadReceipt(paid) || !Array.isArray(paid.data) || !paid.data.every(o => o && isValidUuid(o.id)
          && typeof o.program_id === "string" && typeof o.tier_type === "string" && Object.hasOwn(TIER_RANK, o.tier_type)
          && typeof o.amount === "number" && Number.isSafeInteger(o.amount) && o.amount >= 0 && ["confirmed", "paid"].includes(o.status))) throw new Error("Unavailable paid orders");
        if (current()) {
          setExistingPendingOrder(pending.order);
          setUserPaidOrders(paid.data.filter(o => o.order_kind !== 'modular') as UserPaidOrder[]);
        }
      } catch {
        if (current()) setLoadError("Status akun atau pesanan belum dapat diperiksa. Muat ulang sebelum melanjutkan checkout.");
      } finally {
        if (current()) setIsCheckingAuth(false);
      }
    };
    void checkAuth();
    return () => { cancelled = true; };
  }, []);

  // 3. Fetch public module catalog for authoritative pricing and titles
  React.useEffect(() => {
    if (!program?.id || !isValidUuid(program.id)) return;
    let isCancelled = false;
    setProgramModules([]);
    setLoadedCatalogProgramId(null);
    getPublicModulesAction(program.id)
      .then((res) => {
        if (isCancelled) return;
        if (res && res.success === true && Array.isArray(res.data)) {
          setProgramModules(res.data);
          setModulesError(null);
        } else {
          setProgramModules([]);
          setModulesError("Katalog modul belum dapat dimuat. Silakan coba lagi nanti.");
        }
      })
      .catch(() => {
        if (isCancelled) return;
        setProgramModules([]);
        setModulesError("Katalog modul belum dapat dimuat. Silakan coba lagi nanti.");
      })
      .finally(() => {
        if (!isCancelled) setLoadedCatalogProgramId(program.id);
      });
    return () => {
      isCancelled = true;
    };
  }, [program?.id]);

  // Public active manual destinations only; empty/unavailable accounts cannot create an order.
  React.useEffect(() => {
    let cancelled = false;
    getCheckoutPaymentAccounts().then((result) => {
      if (cancelled) return;
      if (!result || result.success !== true || !Array.isArray(result.accounts) || !result.accounts.every(a => a && isValidUuid(a.id) && a.is_active === true && ["bank_transfer", "ewallet"].includes(a.method_type))) throw new Error("Unavailable accounts");
      setPaymentAccounts(result.accounts);
      setSelectedAccountId(result.accounts[0]?.id || "");
    }).catch(() => {
      if (!cancelled) setManualAccountsError("Rekening pembayaran belum dapat diperiksa. Silakan coba lagi nanti.");
    }).finally(() => { if (!cancelled) setAccountsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // 5. Unconditional memoized selections and calculations before any early returns (Rules of Hooks)
  const rawTier = selectedTierType || tierParam || "";
  const mappedTierType =
    rawTier === "self_paced" || rawTier === "junior"
      ? "junior"
      : rawTier === "bootcamp" || rawTier === "complete"
      ? "complete"
      : rawTier === "mentoring" || rawTier === "expert"
      ? "expert"
      : rawTier;

  // Authoritative tier matching - strictly NO unsafe fallback to junior!
  const selectedTier = React.useMemo(() => {
    return (
      program?.tiers?.find((t: CheckoutTier) => t.tier_type === mappedTierType) ||
      null
    );
  }, [program?.tiers, mappedTierType]);

  const actualTierType = selectedTier?.tier_type || mappedTierType;
  const isModularPackage = actualTierType === "junior" || actualTierType === "self_paced";
  const isUnknownTier = !selectedTier;
  const programIdentifier = program?.slug || program?.id || programSlug || "";


  // Parse selection from URL query parameter (?modules=uuid1,uuid2)
  const parsedUrlSelection = React.useMemo(() => {
    return parseModuleSelectionParam(modulesParam);
  }, [modulesParam]);

  // Validate parsed selection against authoritative fresh program modules
  const validatedSelection = React.useMemo(() => {
    if (isLoadingModules) {
      return { valid: true, selectedModules: [], isLoading: true };
    }
    if (parsedUrlSelection.error) {
      return { valid: false, selectedModules: [], error: parsedUrlSelection.error, isLoading: false };
    }
    if (parsedUrlSelection.validIds.length === 0) {
      return { valid: true, selectedModules: [], isLoading: false };
    }
    const val = validateModuleSelectionAgainstCatalog(
      parsedUrlSelection.validIds,
      programModules,
      program?.id
    );
    return { ...val, isLoading: false };
  }, [isLoadingModules, parsedUrlSelection, programModules, program?.id]);

  const selectedModulesList = validatedSelection.selectedModules;
  const selectionError = checkoutQuery.invalidSelection ? "Pilihan checkout tidak valid. Pilih kembali modul atau paket dari halaman program." : !isLoadingModules ? parsedUrlSelection.error || validatedSelection.error || null : null;
  const hasExplicitSelection = !isLoadingModules && parsedUrlSelection.validIds.length > 0 && !selectionError;

  // Live dynamic safe integer sum for selected modules
  const dynamicModulesPrice = React.useMemo(() => {
    return calculateSelectedModulesTotal(selectedModulesList);
  }, [selectedModulesList]);



  const currentProgramPaid = React.useMemo(() => {
    return userPaidOrders.filter((o: UserPaidOrder) => o.program_id === program?.id);
  }, [userPaidOrders, program?.id]);

  const highestPaid = React.useMemo(() => {
    return currentProgramPaid.sort(
      (a: UserPaidOrder, b: UserPaidOrder) => (TIER_RANK[b.tier_type] || 0) - (TIER_RANK[a.tier_type] || 0)
    )[0];
  }, [currentProgramPaid]);

  const isUpgrade =
    highestPaid && (TIER_RANK[mappedTierType] || 0) > (TIER_RANK[highestPaid.tier_type] || 0);
  // Paid labels are not verified credit. Canonical quote is sole discount authority.
  const upgradeDiscount = 0;

  // Base price calculation:
  // For Paket 1 ('junior'):
  // If no selection or error: price is 0 IDR (NEVER fall back to full-tier package price!)
  // If valid selection: exact sum of selected modules (dynamicModulesPrice)
  // For Paket 2 & 3: full bundle package price
  const price = isModularPackage
    ? hasExplicitSelection
      ? dynamicModulesPrice
      : 0
    : selectedTier?.price || 0;

  const originalPrice = isModularPackage
    ? price
    : selectedTier?.original_price || 0;

  const isDiscounted = !isModularPackage && originalPrice > price;
  const quoteSelection = JSON.stringify([ownerId, program?.id, actualTierType, selectedModulesList.map(m => m.id).sort()]);
  const [quotedSelection, setQuotedSelection] = React.useState('');
  const nativeMethod = paymentMethodType !== 'manual_transfer' && paymentMethodType !== 'midtrans' ? paymentMethodType : null;
  const coreSelectionKey = JSON.stringify([quoteSelection,nativeMethod]);
  const nativeEnabled = nativeMethod !== null && coreMethods.includes(nativeMethod);
  const activeCoreQuote = nativeEnabled && coreQuote?.key === coreSelectionKey ? coreQuote : null;
  React.useEffect(() => {
    let current = true;
    setCoreMethods([]);
    if (ownerId && isAuthenticated) {
      getEnabledMidtransCoreMethodsAction().then(methods => {
        if (current) setCoreMethods(methods.filter(method => Object.hasOwn(MIDTRANS_CORE_METHOD_LABELS, method)));
      }).catch(() => {});
    }
    return () => { current = false; };
  }, [ownerId,isAuthenticated]);
  React.useEffect(() => {
    let current = true;
    setCoreQuote(null);
    if (!nativeMethod || !nativeEnabled || !isAuthenticated || !program || selectionError || !['junior','expert','complete'].includes(actualTierType) ||
        (isModularPackage && !hasExplicitSelection)) return;
    const input = { programId:program.id, orderKind:isModularPackage ? 'modular' as const : 'bundle' as const,
      tierType:actualTierType as 'junior' | 'expert' | 'complete', moduleIds:isModularPackage ? selectedModulesList.map(m=>m.id).sort() : [], method:nativeMethod };
    getMidtransCoreCheckoutQuoteAction(input).then(result => {
      if (current && result.success && result.quote.method === nativeMethod && Number.isSafeInteger(result.quote.amount) && result.quote.amount > 0 &&
          /^[a-f0-9]{64}$/.test(result.quote.quoteHash)) setCoreQuote({key:coreSelectionKey,...result.quote});
    }).catch(() => {});
    return () => { current = false; };
  }, [coreSelectionKey,nativeEnabled,isAuthenticated,selectionError,hasExplicitSelection]);
  React.useEffect(() => {
    let cancelled = false;
    setMidtransQuote(null);
    setQuoteConsent('');
    if (paymentMethodType !== 'midtrans' || !isAuthenticated || !program || selectionError || !['junior','expert','complete'].includes(actualTierType) || (isModularPackage && !hasExplicitSelection)) return;
    const selectors = { programId: program.id, orderKind: isModularPackage ? 'modular' as const : 'bundle' as const,
      tierType: actualTierType as 'junior' | 'expert' | 'complete', moduleIds: isModularPackage ? selectedModulesList.map(m => m.id).sort() : [] };
    getMidtransCheckoutQuoteAction(selectors).then(result => {
      if (cancelled) return;
      if (result.success && result.quote.programId === selectors.programId && result.quote.tierType === selectors.tierType && JSON.stringify(result.quote.moduleIds) === JSON.stringify(selectors.moduleIds)) {
        setMidtransQuote(result.quote);
        setQuotedSelection(quoteSelection);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [quoteSelection, paymentMethodType, isAuthenticated, selectionError, hasExplicitSelection]);
  React.useEffect(() => {
    const client = createClient();
    const identity = initialOwnerContext(() => {
      authReadOwner.current = null;
      ++authReadEpoch.current;
      activeIntent.current = null;
      setExistingPendingOrder(null);
      setUserPaidOrders([]);
      setIsCheckingAuth(false);
      setMidtransQuote(null);
      setQuoteConsent('');
      setCoreMethods([]);
      setCoreQuote(null);
      setIsAuthenticated(false);
      setOwnerId('');
      setLoadError('Sesi berubah. Muat ulang untuk memverifikasi akun dan pesanan.');
    });
    authIdentity.current = identity;
    const subscription = client.auth.onAuthStateChange(identity.event);
    return () => subscription.data.subscription.unsubscribe();
  }, []);
  React.useEffect(() => {
    if (paymentMethodType === 'manual_transfer' || !ownerId) return;
    // Hint only, never authority; no instructions/private payload persisted.
    // Retain the same intent key across revisits, including ambiguous starts.
    try {
      const storageKey = nativeMethod ? 'midtrans-core-intent:' + coreSelectionKey : 'midtrans-intent:' + quoteSelection;
      const stored = window.sessionStorage?.getItem(storageKey);
      if (stored && /^[\x21-\x7e]{16,128}$/.test(stored)) requestKeyRef.current = stored;
      else {
        requestKeyRef.current = 'req_' + window.crypto.randomUUID();
        window.sessionStorage?.setItem(storageKey, requestKeyRef.current);
      }
    } catch { requestKeyRef.current = ''; }
  }, [quoteSelection,coreSelectionKey,paymentMethodType,ownerId]);
  const midtransReady = coreMethods.length === 0 && !!midtransQuote?.eligible && quotedSelection === quoteSelection && quoteConsent === midtransQuote.quoteHash;
  const finalPrice = activeCoreQuote?.amount ?? (paymentMethodType === 'midtrans' && quotedSelection === quoteSelection && midtransQuote ? midtransQuote.amount : price);

  const bankAccounts = React.useMemo(() => {
    return paymentAccounts.filter((a) => a.method_type === "bank_transfer");
  }, [paymentAccounts]);

  const ewalletAccounts = React.useMemo(() => {
    return paymentAccounts.filter((a) => a.method_type === "ewallet");
  }, [paymentAccounts]);

  const intentKey = JSON.stringify([queryKey, program?.id, actualTierType, selectedAccountId, paymentMethodType,
    selectedModulesList.map(m => m.id), finalPrice, activeCoreQuote?.quoteHash, midtransReady, existingPendingOrder?.id, existingPendingOrder?.payment_proof_url, isAuthenticated, loadError]);
  const intentToken = React.useMemo(() => ({}), [intentKey]);
  const activeIntent = React.useRef<object | null>(null);
  // Publish only committed intent, before paint/events; no ref mutation during render.
  React.useLayoutEffect(() => {
    activeIntent.current = intentToken;
    return () => { activeIntent.current = null; };
  }, [intentToken]);
  const isCurrentIntent = () => activeIntent.current === intentToken;

  const handleCancelPending = async () => {
    if (!isCurrentIntent() || !existingPendingOrder || submitLock.current || checkoutUncertain || checkoutCompleted) return;
    if (!window.confirm("Batalkan pesanan? Jika sudah membayar, jangan membayar ulang dan hubungi admin.")) return;
    submitLock.current = true;
    setIsCancellingPending(true);
    let cancelled = false;
    try {
      const target = existingPendingOrder;
      const res = await cancelCheckoutOrder(target.id);
      if (!isCurrentIntent()) throw new Error("Changed cancellation context");
      if (res?.success === true) {
        setExistingPendingOrder(null);
        cancelled = true;
        return;
      }
      if (res?.outcome !== 'requires_review') throw new Error("Unknown cancellation");

      // The canonical action independently verifies the owner and provider of this exact order.
      const result = await cancelMidtransCheckoutAction(target.id);
      if (!isCurrentIntent()) throw new Error("Changed cancellation context");
      const next = result?.success === true && isMidtransPaymentFor(result.payment, target.id, target.program_id)
        ? result.payment : null;
      if (result?.success === true && next && result.cancelled === true && result.outcome === 'cancelled' && isMidtransPaymentClosed(next)) {
        setExistingPendingOrder(null);
        cancelled = true;
        return;
      }
      setCheckoutUncertain(true);
      if (next?.paymentState === 'received') {
        setSubmitError('Pembayaran sudah tercatat. Periksa status pesanan yang sama; jangan membayar ulang.');
      } else if (result?.success === true && next?.paymentState === 'awaiting_payment' && next.reviewReason === null && result.cancelled === false && result.outcome === 'cancel_pending') {
        setSubmitError(MIDTRANS_CANCEL_PENDING);
      } else if (result?.success === true && next && (result.outcome === 'requires_review' || next.paymentState === 'needs_review' || next.reviewReason)) {
        setSubmitError(MIDTRANS_CANCEL_REVIEW);
      } else {
        setSubmitError(MIDTRANS_CANCEL_UNKNOWN);
      }
    } catch {
      if (activeIntent.current !== null) {
        setCheckoutUncertain(true);
        setSubmitError("Hasil pembatalan untuk pilihan sebelumnya perlu diperiksa. Periksa pesanan sebelum membuat pembayaran baru.");
      }
    } finally {
      if (activeIntent.current !== null) setIsCancellingPending(false);
      if (cancelled) submitLock.current = false;
    }
  };

  const handleTierChange = (newTier: string) => {
    const mapped = newTier === "bootcamp" ? "complete" : newTier;
    if (mapped === "junior") {
      // If user has previous valid selections in URL, switch to junior
      if (hasExplicitSelection && selectedModulesList.length > 0) {
        setSelectedTierType("junior");
      } else {
        // If no valid selection exists, route to public landing page for selection
        router.push(`/belajar-mandiri/${encodeURIComponent(programIdentifier)}`);
      }
    } else {
      setSelectedTierType(mapped);
    }
  };

  const handleCreateOrder = async () => {
    // State alone cannot serialize two clicks captured before React rerenders.
    if (!isCurrentIntent() || submitLock.current || checkoutUncertain || checkoutCompleted) return;
    if (isCheckingAuth || (paymentMethodType === 'manual_transfer' && accountsLoading) || !isAuthenticated || loadError || isLoadingProgram || !isQueryCurrent || !isProgramCurrent || !program) {
      setSubmitError("Data akun dan program belum dapat diperiksa.");
      return;
    }
    if (!selectedTier || isUnknownTier || checkoutQuery.invalidSelection || selectionError) {
      setSubmitError("Paket atau pilihan modul tidak valid. Pilih kembali dari halaman program.");
      return;
    }
    if (paymentMethodType === 'manual_transfer' && isUpgrade) {
      setSubmitError('Kredit upgrade memerlukan verifikasi admin. Jangan membuat pembayaran baru.');
      return;
    }
    if (paymentMethodType === 'manual_transfer' && (manualAccountsError || !paymentAccounts.some(a => a.id === selectedAccountId && a.is_active === true))) {
      setSubmitError(t("err_account"));
      return;
    }
    if (existingPendingOrder && (isModularPackage || existingPendingOrder.payment_proof_url || existingPendingOrder.program_id !== program.id)) {
      setSubmitError("Selesaikan atau periksa pesanan sebelumnya terlebih dahulu.");
      return;
    }
    if (isModularPackage && (isLoadingModules || modulesError || !hasExplicitSelection || selectedModulesList.length === 0)) {
      setSubmitError("Pilih minimal satu modul dari katalog yang berhasil dimuat.");
      return;
    }
    submitLock.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    let release = true;
    const uncertain = (message = "Hasil pembuatan pesanan belum dapat dipastikan. Jangan membuat pesanan atau pembayaran baru. Periksa daftar pesanan Anda atau hubungi admin.") => {
      release = false;
      if (activeIntent.current !== null) {
        setCheckoutUncertain(true);
        setSubmitError(message);
      }
    };
    const changedMessage = "Pilihan checkout berubah saat pesanan diproses. Jangan membuat pembayaran baru. Periksa daftar pesanan atau hubungi admin.";
    try {
      if (nativeMethod) {
        if (!activeCoreQuote || existingPendingOrder || !requestKeyRef.current) {
          setSubmitError('Harga belum terverifikasi atau masih ada pesanan yang perlu diperiksa.'); return;
        }
        const result = await createMidtransCoreCheckoutAction({
          programId:program.id,orderKind:isModularPackage ? 'modular' : 'bundle',tierType:actualTierType as 'junior' | 'expert' | 'complete',
          moduleIds:isModularPackage ? selectedModulesList.map(m=>m.id).sort() : [],method:nativeMethod,
          expectedQuoteHash:activeCoreQuote.quoteHash,requestKey:requestKeyRef.current,
        });
        if (!isCurrentIntent()) { uncertain(changedMessage); return; }
        const next = result?.success === true && result.payment.programId === program.id && result.payment.method === nativeMethod && result.payment.amount === activeCoreQuote.amount
          ? result.payment.orderId : result?.success === false && result.code === 'MIDTRANS_CORE_CHECK_ORDER' && 'orderId' in result ? result.orderId : null;
        if (!isValidUuid(next)) { uncertain(); return; }
        release = false;
        setCheckoutCompleted(true);
        router.push(`/pembeli/payment/${next}`);
        return;
      }
      if (paymentMethodType === 'midtrans') {
        if (!midtransReady || !midtransQuote || existingPendingOrder) { setSubmitError('Periksa quote dan pesanan sebelumnya; persetujuan harga baru diperlukan.'); return; }
        const result = await createMidtransCheckoutAction({
          programId: program.id, orderKind: midtransQuote.orderKind, tierType: midtransQuote.tierType,
          moduleIds: midtransQuote.moduleIds, expectedQuoteHash: midtransQuote.quoteHash,
          requestKey: requestKeyRef.current,
        });
        if (!isCurrentIntent()) { uncertain(changedMessage); return; }
        if (!result || !result.success || result.payment.programId !== program.id || !isValidUuid(result.payment.orderId)) {
          uncertain(); return;
        }
        release = false;
        setCheckoutCompleted(true);
        router.push(`/pembeli/payment/${result.payment.orderId}`);
        return;
      }
      if (isModularPackage) {
        const modResult = await createModularOrder({ programId: program.id, moduleIds: selectedModulesList.map(m => m.id), paymentMethod: "manual_transfer", paymentAccountId: selectedAccountId, requestKey: requestKeyRef.current });
        if (modResult?.success === false && (modResult.outcome === "not_started" || modResult.outcome === "rejected")) {
          if (isCurrentIntent()) setSubmitError(modResult.code === "DB_MIGRATION_REQUIRED" ? "Pembaruan database diperlukan sebelum pembelian modul tersedia." : "Pesanan belum dapat diproses. Periksa akun, pilihan, atau pesanan sebelumnya.");
          return;
        }
        if (!isCurrentIntent()) { uncertain(changedMessage); return; }
        if (!isCheckoutCreated(modResult) || !Array.isArray(modResult.items) || modResult.items.length !== selectedModulesList.length
          || typeof modResult.amount !== "number" || !Number.isSafeInteger(modResult.amount) || modResult.amount <= 0) {
          uncertain(); return;
        }
        release = false;
        setCheckoutCompleted(true);
        router.push(`/pembeli/payment/${modResult.orderId}`);
        return;
      }
      const result = await createCheckoutOrder({ programId: program.id, tierType: selectedTier.tier_type, paymentMethod: "manual_transfer", notes: `Selected account: ${selectedAccountId}` });
      if (result?.success === false && "outcome" in result && result.outcome === "not_started") {
        if (isCurrentIntent()) setSubmitError("Pesanan belum dimulai. Periksa akun, paket, dan rekening pembayaran sebelum mencoba kembali.");
        return;
      }
      if (!isCurrentIntent()) { uncertain(changedMessage); return; }
      // Other legacy bundle failures lack a reliable commit-status receipt. Do not infer rollback.
      if (!isCheckoutCreated(result)) { uncertain(); return; }
      release = false;
      setCheckoutCompleted(true);
      router.push(`/pembeli/payment/${result.orderId}`);
    } catch {
      uncertain();
    } finally {
      if (activeIntent.current !== null) setIsSubmitting(false);
      if (release) submitLock.current = false;
    }
  };

  // --- EARLY RETURNS (Conditional renders after ALL hooks) ---

  if (isCheckingAuth) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-e17-navy mb-4" />
        <p className="text-slate-600">{t("loading")}</p>
      </div>
    );
  }

  if (loadError) {
    return <div className="max-w-xl mx-auto p-8 text-center"><p role="alert">{loadError}</p><Button className="mt-4" onClick={() => window.location.reload()}>Muat Ulang</Button></div>;
  }

  if (!isAuthenticated) {
    const basePath = locale === "en" ? "/en/checkout" : "/checkout";
    const currentPath = `${basePath}?program=${encodeURIComponent(programSlug || "")}&tier=${encodeURIComponent(tierParam || "complete")}${
      modulesParam ? `&modules=${encodeURIComponent(modulesParam)}` : ""
    }${checkoutQuery.invalidSelection ? "&error=invalid_selection" : ""}`;
    return (
      <div className="max-w-md mx-auto px-6 py-12 md:py-20 min-h-[60vh]">
        <div className="bg-white rounded-2xl border-2 border-orange-200 p-8 shadow-lg text-center">
          <div className="w-20 h-20 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <LogIn className="w-10 h-10 text-orange-600" />
          </div>
          <h2 className="text-2xl font-extrabold text-slate-900 mb-3">
            {t("login_required")}
          </h2>
          <p className="text-slate-600 mb-6">{t("login_desc")}</p>
          <div className="space-y-3">
            <Link
              href={`/pembeli/login?next=${encodeURIComponent(currentPath)}`}
              className="block w-full bg-e17-navy hover:bg-e17-navy/90 text-white font-bold py-3 px-6 rounded-xl transition-colors"
            >
              {t("login_now")}
            </Link>
            <Link
              href={`/pembeli/register?next=${encodeURIComponent(currentPath)}`}
              className="block w-full bg-white border-2 border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-3 px-6 rounded-xl transition-colors"
            >
              {t("register")}
            </Link>
            <Link href="/" className="block text-sm text-slate-500 hover:text-slate-700 mt-4">
              {t("back_home")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isLoadingProgram || !isQueryCurrent || (program && !isProgramCurrent)) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-e17-navy mb-4" />
        <p className="text-slate-600">{t("loading")}</p>
      </div>
    );
  }

  if (!program) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <h2 className="text-2xl font-bold text-slate-900 mb-4">{t("not_found")}</h2>
        <Link href="/" className="text-orange-500 hover:underline">
          {t("back_home")}
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-12 md:py-20 min-h-screen">
      {checkoutQuery.invalidSelection && <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">
        <p>Pilihan checkout tidak valid. Pilih kembali modul atau paket dari halaman program.</p>
        <Link href={`/belajar-mandiri/${encodeURIComponent(programIdentifier)}`} className="underline">Pilih Kembali dari Halaman Program</Link>
      </div>}
      <Link
        href="/"
        className="inline-flex items-center text-sm font-medium text-slate-500 hover:text-slate-900 mb-8 transition-colors"
      >
        <ArrowLeft className="w-4 h-4 mr-2" /> Kembali ke Beranda
      </Link>

      {/* Existing Pending Order Warning Banner */}
      {existingPendingOrder && (
        <div className="mb-8 p-5 rounded-2xl border-2 border-amber-300 bg-amber-50/90 shadow-sm">
          <div className="flex items-start gap-3">
            <Clock className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
            <div className="flex-1">
              <h3 className="font-bold text-amber-900 text-sm md:text-base">
                {existingPendingOrder.payment_proof_url
                  ? "Bukti Pembayaran Sedang Diverifikasi Admin"
                  : "Anda Memiliki Pesanan yang Belum Selesai"}
              </h3>
              <p className="text-xs md:text-sm text-amber-800 mt-1 leading-relaxed">
                {checkoutUncertain || isCancellingPending ? (
                  "Periksa status pesanan yang sama sebelum membuat pembayaran baru."
                ) : existingPendingOrder.program_id === program.id ? (
                  existingPendingOrder.payment_proof_url ? (
                    "Anda telah mengunggah bukti transfer untuk program ini. Admin kami sedang memverifikasinya. Anda dapat memantau statusnya di halaman pembayaran atau Kelas Saya."
                  ) : (
                    "Anda sudah memiliki pesanan pending untuk program ini. Anda dapat melanjutkan pembayaran tersebut atau membatalkannya jika ingin mengganti pilihan tier/paket."
                  )
                ) : (
                  `Anda masih memiliki tagihan yang belum selesai untuk program "${existingPendingOrder.program_name}". Agar pembayaran tidak menumpuk, harap selesaikan atau batalkan pesanan tersebut terlebih dahulu sebelum memesan program lain.`
                )}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Link
                  href={`/pembeli/payment/${existingPendingOrder.id}`}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs md:text-sm font-bold shadow-sm transition-colors"
                >
                  <Clock className="w-4 h-4" />
                  {existingPendingOrder.payment_proof_url || checkoutUncertain || isCancellingPending
                    ? "Lihat Status Pesanan"
                    : "Lanjutkan Pembayaran"}
                </Link>

                <button
                  type="button"
                  onClick={handleCancelPending}
                  disabled={isCancellingPending || checkoutUncertain}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl text-xs md:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isCancellingPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  Batalkan Pesanan Ini
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-7 space-y-8">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 mb-2">{t("title")}</h1>
            <p className="text-slate-600">{t("subtitle")}</p>
          </div>

          {/* Program Info Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4 border-b border-slate-100 pb-4">
              {t("selected_program")}
            </h2>
            <div className="flex flex-col md:flex-row gap-4 items-start">
              <div className="w-16 h-16 bg-slate-100 rounded-lg flex items-center justify-center shrink-0">
                <ShieldCheck className="w-8 h-8 text-orange-500" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-900">{program.name}</h3>
                <p className="text-slate-600 text-sm mt-1">{program.description}</p>
              </div>
            </div>
          </div>

          {/* Tier Selection Card */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider mb-4 border-b border-slate-100 pb-4">
              {t("select_tier")}
            </h2>
            <div className="space-y-3">
              {program.tiers?.map((tier: CheckoutTier) => {
                const isSelected =
                  selectedTierType === tier.tier_type ||
                  (selectedTierType === "complete" && tier.tier_type === "bootcamp");

                return (
                  <label
                    key={tier.tier_type}
                    className={`flex items-start p-4 border rounded-xl cursor-pointer transition-all ${
                      isSelected
                        ? "border-orange-500 bg-orange-50/50 ring-1 ring-orange-500"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="tier"
                      value={tier.tier_type}
                      checked={isSelected}
                      onChange={() => handleTierChange(tier.tier_type)}
                      className="mt-1 w-4 h-4 text-orange-600 focus:ring-orange-500 border-slate-300"
                    />
                    <div className="ml-3 flex-1">
                      <div className="flex justify-between items-center mb-1">
                        <span className="font-bold text-slate-900">{tier.label}</span>
                        <span className="font-bold text-slate-900">
                          {tier.tier_type === "junior"
                            ? hasExplicitSelection
                              ? formatPrice(dynamicModulesPrice)
                              : "Modular (Pilih Modul)"
                            : formatPrice(tier.price)}
                        </span>
                      </div>
                      <ul className="mt-2 space-y-1">
                        {tier.features?.slice(0, 3).map((feat: string, i: number) => (
                          <li key={i} className="text-xs text-slate-600 flex items-center">
                            <CheckCircle className="w-3 h-3 text-green-500 mr-1.5 shrink-0" />{" "}
                            {feat}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* READ-ONLY Modular Summary for Paket 1 (Self Paced) - Selection belongs on Landing Page */}
          {isModularPackage && (
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-orange-500 text-white flex items-center justify-center font-bold text-xs">
                    <Layers className="w-3.5 h-3.5" />
                  </span>
                  <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    Daftar Modul yang Dipilih
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-orange-600 bg-orange-50 px-2.5 py-0.5 rounded-full border border-orange-200">
                  Paket 1: Self Paced
                </span>
              </div>

              {/* Catalog Error Notice */}
              {modulesError && (
                <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs">
                  <p className="font-semibold">Pemberitahuan Katalog Modul:</p>
                  <p className="mt-0.5">{modulesError}</p>
                </div>
              )}

              {isLoadingModules && (
                <p role="status" className="text-sm text-slate-500">Memuat katalog modul...</p>
              )}

              {/* Case A: Completed catalog request without a selection */}
              {!isLoadingModules && !modulesError && !hasExplicitSelection && !selectionError && (
                <div className="p-5 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/80 text-center space-y-3">
                  <AlertCircle className="w-8 h-8 text-amber-600 mx-auto" />
                  <div>
                    <h3 className="font-bold text-amber-900 text-sm">
                      Belum Ada Modul yang Dipilih
                    </h3>
                    <p className="text-xs text-amber-800 mt-1 max-w-md mx-auto leading-relaxed">
                      Paket Belajar Mandiri (Self Paced) memerlukan Anda untuk memilih modul materi yang diinginkan terlebih dahulu di halaman Belajar Mandiri.
                    </p>
                  </div>
                  <Link
                    href={`/belajar-mandiri/${encodeURIComponent(programIdentifier)}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition-colors shadow-sm"
                  >
                    <span>Pilih Modul di Halaman Belajar Mandiri</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}

              {/* Case B: URL Selection Error (malformed UUID, duplicates, cross-program, unknown ID) */}
              {selectionError && !checkoutQuery.invalidSelection && (
                <div className="p-5 rounded-xl border-2 border-rose-300 bg-rose-50 text-rose-900 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="font-bold text-sm text-rose-900">
                        Pilihan Modul dari URL Tidak Valid
                      </h3>
                      <p className="text-xs text-rose-700 mt-1 leading-relaxed">
                        {selectionError}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={`/belajar-mandiri/${encodeURIComponent(programIdentifier)}`}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                  >
                    <span>Pilih Ulang Modul di Belajar Mandiri</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )}

              {/* Case C: Valid selection present -> Clean Read-Only Itemized Breakdown */}
              {hasExplicitSelection && selectedModulesList.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 pb-1">
                    <span>{selectedModulesList.length} modul terpilih untuk pembelian mandiri:</span>
                    <Link
                      href={`/belajar-mandiri/${encodeURIComponent(programIdentifier)}?modules=${encodeURIComponent(
                        parsedUrlSelection.validIds.join(",")
                      )}`}
                      className="inline-flex items-center gap-1 font-semibold text-orange-600 hover:text-orange-700 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Ubah pilihan modul
                    </Link>
                  </div>

                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden bg-slate-50/50">
                    {selectedModulesList.map((mod, idx) => (
                      <div
                        key={mod.id}
                        className="p-3.5 sm:p-4 flex items-center justify-between gap-3 text-xs sm:text-sm bg-white"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-md bg-orange-100 text-orange-800 font-bold text-[11px] flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-slate-900 truncate">{mod.title}</span>
                        </div>
                        <span className="font-mono font-bold text-slate-800 shrink-0">
                          {formatPrice(mod.price_idr)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 text-xs leading-relaxed flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Informasi Transaksi Modul Mandiri:</p>
                      <p className="text-amber-800 mt-0.5">
                        Pembayaran otomatis diverifikasi melalui Midtrans. Transfer manual diperiksa admin; pengiriman bukti tidak langsung membuka akses.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Full Program Bundle Authoritative Notice for Packages 2 & 3 */}
          {!isModularPackage && (
            <div className="bg-gradient-to-r from-slate-50 to-indigo-50/40 rounded-xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="flex-1">
                  <h3 className="font-bold text-slate-900 text-sm">
                    Akses Penuh: Full Program Bundle ({selectedTier?.label})
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Seluruh modul + manfaat sesuai paket yang dipilih:
                  </p>
                  <ul className="mt-2 space-y-1">
                    {selectedTier?.features?.map((feat: string, i: number) => (
                      <li key={i} className="text-xs text-slate-700 flex items-center gap-1.5">
                        <CheckCircle className="w-3 h-3 text-emerald-500 shrink-0" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Payment Method Selector */}
          <div className="bg-white rounded-[28px] border border-[var(--color-cream-line)] p-5 sm:p-7 shadow-sm">
            <h2 className="font-display text-xl font-black italic uppercase tracking-tight text-[var(--color-ink)]">
              Pilih Metode Pembayaran
            </h2>
            <p className="mt-1 mb-5 text-sm text-[var(--color-muted)]">Pilih satu cara bayar. Total akhir tampil di metode yang kamu pilih.</p>

            <fieldset className="mb-5 space-y-5">
              <legend className="sr-only">Metode pembayaran</legend>
              <div>
                <p className="mb-2 text-sm font-bold text-[var(--color-ink-2)]">Transfer Manual</p>
                <label className={methodCardClass(paymentMethodType === "manual_transfer")}>
                  <span className="row-span-2 flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-xl bg-[var(--color-paper)] text-[var(--color-ink)] sm:row-span-1 sm:self-center" aria-hidden="true">
                    <Building className="w-5 h-5" />
                  </span>
                  <span className="col-start-2 row-start-1 min-w-0">
                    <span className="block text-[15px] font-bold text-[var(--color-ink)]">Transfer Manual</span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-muted)]">
                      BCA, Mandiri, BSI, atau E-Wallet admin. Konfirmasi via upload bukti transfer.
                    </span>
                  </span>
                  {paymentMethodType === "manual_transfer" && <strong className="col-start-2 row-start-2 font-mono text-sm text-[var(--color-ink)] sm:col-start-3 sm:row-start-1">{formatPrice(finalPrice)}</strong>}
                  <input
                    type="radio"
                    name="paymentMethodType"
                    value="manual_transfer"
                    checked={paymentMethodType === "manual_transfer"}
                    onChange={() => setPaymentMethodType("manual_transfer")}
                    className={methodRadioClass}
                  />
                </label>
              </div>

              {coreMethods.length > 0 && ([
                // One QRIS code is payable from every e-wallet and m-banking app, so no separate e-wallet choice is offered.
                ['qris', 'QRIS', 'Bisa dibayar dari GoPay, DANA, OVO, ShopeePay, LinkAja, atau m-banking.', QrCode],
                ['bni_va', 'Virtual Account', 'Transfer ke nomor VA BNI dari m-banking, internet banking, atau ATM.', Landmark],
              ] as const).filter(([method]) => coreMethods.includes(method)).map(([method, group, hint, Icon]) => (
                <div key={method}>
                  <p className="mb-2 text-sm font-bold text-[var(--color-ink-2)]">{group}</p>
                  <label className={methodCardClass(nativeMethod === method)}>
                    <span className="row-span-2 flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-xl bg-[var(--color-paper)] text-[var(--color-ink)] sm:row-span-1 sm:self-center" aria-hidden="true">
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="col-start-2 row-start-1 min-w-0">
                      <span className="block text-[15px] font-bold text-[var(--color-ink)]">{MIDTRANS_CORE_METHOD_LABELS[method]}</span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-muted)]">{hint} Status diperbarui otomatis.</span>
                    </span>
                    {nativeMethod === method && activeCoreQuote && <strong className="col-start-2 row-start-2 font-mono text-sm text-[var(--color-ink)] sm:col-start-3 sm:row-start-1">{formatPrice(activeCoreQuote.amount)}</strong>}
                    <input type="radio" name="paymentMethodType" value={method} checked={nativeMethod === method} onChange={() => setPaymentMethodType(method)} className={methodRadioClass} />
                  </label>
                </div>
              ))}

              {coreMethods.length === 0 && <label className={methodCardClass(paymentMethodType === "midtrans")}>
                <span className="row-span-2 flex h-11 w-11 shrink-0 items-center justify-center self-start rounded-xl bg-[var(--color-paper)] text-[var(--color-ink)] sm:row-span-1 sm:self-center" aria-hidden="true">
                  <QrCode className="w-5 h-5" />
                </span>
                <span className="col-start-2 row-start-1 min-w-0">
                  <span className="block text-[15px] font-bold text-[var(--color-ink)]">Midtrans Snap</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-[var(--color-muted)]">Untuk uji coba, bukan pembayaran dengan uang sungguhan. Jika tersedia, langkah berikutnya membuka halaman Midtrans.</span>
                </span>
                <input
                  type="radio"
                  name="paymentMethodType"
                  value="midtrans"
                  checked={paymentMethodType === "midtrans"}
                  onChange={() => setPaymentMethodType("midtrans")}
                  className={methodRadioClass}
                />
              </label>}
            </fieldset>

            {/* If Manual Transfer: Show accounts selector */}
            {paymentMethodType === "manual_transfer" && (
              <div className="pt-2 border-t border-slate-100">
                <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                  {t("select_account")}
                </h3>
                {manualAccountsError && <p role="alert" className="text-sm text-red-700">{manualAccountsError}</p>}
                {accountsLoading ? (
                  <p className="text-slate-500 text-sm">Memuat rekening pembayaran...</p>
                ) : paymentAccounts.length === 0 ? (
                  <div role="status" className="text-slate-600 text-sm">
                    <p>Belum ada rekening pembayaran aktif yang dapat digunakan. Hubungi admin atau coba lagi nanti.</p>
                    <Button onClick={() => window.location.reload()} className="mt-2">Muat Ulang Rekening</Button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {bankAccounts.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                          {t("bank_transfer")}
                        </p>
                        <div className="space-y-2">
                          {bankAccounts.map((acc) => (
                            <label
                              key={acc.id}
                              className={`flex items-start p-3 border rounded-lg cursor-pointer transition-all ${
                                selectedAccountId === acc.id
                                  ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                                  : "border-slate-200 hover:border-slate-300"
                              }`}
                            >
                              <input
                                type="radio"
                                name="account"
                                value={acc.id}
                                checked={selectedAccountId === acc.id}
                                onChange={(e) => setSelectedAccountId(e.target.value)}
                                className="mt-0.5 w-4 h-4 text-slate-900 focus:ring-slate-900"
                              />
                              <div className="ml-3 flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  <Building className="w-4 h-4 text-slate-600" />
                                  <span className="font-semibold text-slate-900">
                                    {acc.provider_name}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600">
                                  {acc.account_number} - {acc.account_holder}
                                </p>
                              </div>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    {ewalletAccounts.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                          {t("ewallet")}
                        </p>
                        <div className="space-y-2">
                          {ewalletAccounts.map((acc) => (
                            <label
                              key={acc.id}
                              className={`flex items-start p-3 border rounded-lg cursor-pointer transition-all ${
                                selectedAccountId === acc.id
                                  ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                                  : "border-slate-200 hover:border-slate-300"
                              }`}
                            >
                              <input
                                type="radio"
                                name="account"
                                value={acc.id}
                                checked={selectedAccountId === acc.id}
                                onChange={(e) => setSelectedAccountId(e.target.value)}
                                className="mt-0.5 w-4 h-4 text-slate-900 focus:ring-slate-900"
                              />
                              <div className="ml-3 flex-1">
                                <div className="flex items-center gap-2 mb-1">
                                  <Wallet className="w-4 h-4 text-slate-600" />
                                  <span className="font-semibold text-slate-900">
                                    {acc.provider_name}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600">
                                  {acc.account_number} - {acc.account_holder}
                                </p>
                              </div>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

          </div>
        </div>

        {/* Order Summary Sidebar */}
        <div className="lg:col-span-5">
          <div className="bg-[var(--color-ink)] rounded-[28px] p-6 sm:p-7 text-white sticky top-24 shadow-xl">
            <h2 className="font-display text-xl font-black italic uppercase tracking-tight mb-6 border-b border-white/10 pb-4">
              {t("summary")}
            </h2>

            <div className="space-y-4 mb-6">
              <div className="flex justify-between items-start">
                <span className="text-slate-300 text-sm max-w-[70%]">
                  {program.name} ({selectedTier?.label})
                </span>
                <span className="font-semibold font-mono">{formatPrice(isDiscounted ? originalPrice : price)}</span>
              </div>

              {/* Selected Modules Breakdown for Package 1 */}
              {isModularPackage && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-orange-300 font-bold uppercase tracking-wider text-[11px]">
                      Modul Dipilih ({selectedModulesList.length}):
                    </span>
                    <span className="font-mono text-slate-300 font-bold">
                      {formatPrice(dynamicModulesPrice)}
                    </span>
                  </div>

                  {!hasExplicitSelection ? (
                    <div className="p-2.5 rounded-lg bg-amber-500/20 border border-amber-500/30 text-amber-300 text-[11px] space-y-1.5">
                      <p className="font-semibold">
                        {isLoadingModules ? "Memuat katalog modul..." : modulesError ? "Katalog modul gagal dimuat." : "Belum ada modul yang dipilih."}
                      </p>
                      <Link
                        href={`/belajar-mandiri/${encodeURIComponent(programIdentifier)}`}
                        className="inline-flex items-center gap-1 text-orange-300 hover:text-white underline font-bold"
                      >
                        Pilih modul di Belajar Mandiri
                      </Link>
                    </div>
                  ) : (
                    <div className="space-y-1.5 pl-1 max-h-40 overflow-y-auto pr-1">
                      {selectedModulesList.map((m) => (
                        <div
                          key={m.id}
                          className="flex justify-between items-center text-[11px] text-slate-300"
                        >
                          <span className="truncate pr-2">• {m.title}</span>
                          <span className="font-mono text-slate-400 shrink-0">
                            {formatPrice(m.price_idr)}
                          </span>
                        </div>
                      ))}
                      <div className="pt-1 text-right">
                        <Link
                          href={`/belajar-mandiri/${encodeURIComponent(programIdentifier)}?modules=${encodeURIComponent(
                            parsedUrlSelection.validIds.join(",")
                          )}`}
                          className="text-[11px] text-orange-300 hover:text-white underline inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" /> Ubah pilihan modul
                        </Link>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Full bundle note for Package 2 & 3 */}
              {!isModularPackage && (
                <div className="text-[11px] text-slate-400 bg-white/5 p-2.5 rounded-lg border border-white/10 leading-relaxed">
                  Seluruh modul + manfaat sesuai paket yang dipilih ({selectedTier?.label}).
                </div>
              )}

              {isDiscounted && !isUpgrade && (
                <div className="flex justify-between items-center text-green-400">
                  <span className="text-sm">{t("discount")}</span>
                  <span className="font-semibold font-mono">
                    -{formatPrice(originalPrice - price)}
                  </span>
                </div>
              )}

              {activeCoreQuote && activeCoreQuote.creditAmount > 0 && (
                <div className="flex justify-between gap-3 text-emerald-300">
                  <span>Kredit paket</span><span>-{formatPrice(activeCoreQuote.creditAmount)}</span>
                </div>
              )}
              {isUpgrade && upgradeDiscount > 0 && (
                <div className="flex justify-between items-center text-emerald-300 bg-emerald-950/40 p-2.5 rounded-lg border border-emerald-500/30">
                  <span className="text-xs font-semibold">
                    Potongan Upgrade (
                    {highestPaid.tier_type === "junior" ? "Self Paced" : "Mentoring"})
                  </span>
                  <span className="font-bold text-sm font-mono">
                    -{formatPrice(upgradeDiscount)}
                  </span>
                </div>
              )}
            </div>

            <div className="border-t-2 border-dashed border-white/15 pt-5 mb-6 flex justify-between items-end gap-4">
              <span className="text-slate-300 font-medium">{t("total")}</span>
              <span className="text-2xl sm:text-[28px] font-extrabold text-[var(--color-signal-soft)] font-mono tracking-tight">
                {formatPrice(finalPrice)}
              </span>
            </div>

            {submitError && (
              <div className="bg-red-500/20 border border-red-500/30 rounded-lg px-4 py-3 mb-4">
                <p role="alert" className="text-red-300 text-xs sm:text-sm leading-relaxed">{submitError}</p>
                {checkoutUncertain && <Link href="/pembeli/kelas-saya" className="text-white underline mt-2 inline-block">Periksa Daftar Pesanan</Link>}
              </div>
            )}

            <Button
              onClick={handleCreateOrder}
              data-gateway-submit={paymentMethodType !== 'manual_transfer'}
              disabled={
                isSubmitting || isCancellingPending || checkoutUncertain || checkoutCompleted || checkoutQuery.invalidSelection || !!loadError || !isQueryCurrent || !isProgramCurrent || isUnknownTier || !selectedTier ||
                (paymentMethodType === 'manual_transfer' && (accountsLoading || !!manualAccountsError || !selectedAccountId || !!isUpgrade)) ||
                (paymentMethodType === 'midtrans' && (!midtransReady || !!existingPendingOrder)) ||
                (!!nativeMethod && (!activeCoreQuote || !!existingPendingOrder)) ||
                (isModularPackage && (isLoadingModules || !!modulesError || !!selectionError || !hasExplicitSelection || !!existingPendingOrder)) ||
                (!!existingPendingOrder && (!!existingPendingOrder.payment_proof_url || existingPendingOrder.program_id !== program?.id))
              }
              className="w-full bg-[var(--color-signal)] hover:bg-[var(--color-signal-hover)] text-[var(--color-ink)] font-black h-auto min-h-12 py-3.5 px-5 whitespace-normal leading-snug text-sm sm:text-base rounded-full shadow-[var(--shadow-gold)] focus-visible:ring-2 focus-visible:ring-[var(--color-signal-soft)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--color-ink)] disabled:opacity-60 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                t("processing")
              ) : existingPendingOrder?.payment_proof_url ? (
                "Menunggu Verifikasi Admin"
              ) : existingPendingOrder && existingPendingOrder.program_id !== program.id ? (
                "Selesaikan Pesanan Sebelumnya Dahulu"
              ) : existingPendingOrder && existingPendingOrder.program_id === program.id ? (
                "Perbarui & Lanjutkan Pembayaran"
              ) : nativeMethod ? (
                activeCoreQuote ? `Lanjut dengan ${MIDTRANS_CORE_METHOD_LABELS[nativeMethod]} (${formatPrice(activeCoreQuote.amount)})` : 'Harga pembayaran belum terverifikasi'
              ) : paymentMethodType === 'midtrans' ? (
                !midtransReady && (coreMethods.length > 0 || !midtransQuote || quotedSelection !== quoteSelection || !midtransQuote.eligible)
                  ? "Pembayaran otomatis belum siap"
                  : isModularPackage
                  ? `Beli ${selectedModulesList.length} Modul via Midtrans (${formatPrice(finalPrice)})`
                  : isUpgrade
                  ? `Bayar Selisih Upgrade via Midtrans (${formatPrice(finalPrice)})`
                  : `Bayar via Midtrans (${formatPrice(finalPrice)})`
              ) : isModularPackage ? (
                !hasExplicitSelection
                  ? "Pilih Modul Terlebih Dahulu"
                  : !selectedAccountId
                  ? "Pilih Rekening Tujuan"
                  : `Beli ${selectedModulesList.length} Modul (${formatPrice(finalPrice)})`
              ) : isUpgrade ? (
                'Upgrade memerlukan verifikasi admin'
              ) : (
                t("checkout_btn")
              )}
            </Button>

            {paymentMethodType === 'manual_transfer' && isUpgrade && <p role="alert">Kredit upgrade memerlukan verifikasi admin. Harga selisih belum tersedia; jangan membuat pembayaran baru.</p>}
            {nativeMethod && <p role="status" className="mt-3 text-sm text-slate-300">{activeCoreQuote
              ? 'Uji coba Sandbox. Instruksi pembayaran akan tampil di E17Course.'
              : 'Pembayaran otomatis belum bisa dilanjutkan. Periksa pesanan sebelum mencoba lagi.'}</p>}
            {paymentMethodType === 'midtrans' && coreMethods.length === 0 && <div className="mt-3 space-y-2">
              {midtransQuote && quotedSelection === quoteSelection ? <>
                <p>Harga katalog: {formatPrice(midtransQuote.pricing.catalogAmount)}</p>
                <p>Kredit paket tervalidasi: {formatPrice(midtransQuote.pricing.creditAmount)}</p>
                <p>Total: {formatPrice(midtransQuote.amount)} · {midtransQuote.pricing.ruleVersion}</p>
                {midtransQuote.eligible ? <label><input type="checkbox" checked={quoteConsent === midtransQuote.quoteHash} onChange={event => setQuoteConsent(event.target.checked ? midtransQuote.quoteHash : '')} /> Saya menyetujui rincian harga ini.</label> : <p>Kredit upgrade memerlukan verifikasi admin. Jangan membayar ulang.</p>}
              </> : <p role="status">Harga belum terverifikasi. <Link href="/pembeli/kelas-saya" className="underline">Periksa pesananmu</Link> sebelum mencoba lagi.</p>}
            </div>}
            {isModularPackage && paymentMethodType === 'manual_transfer' && (
              <div className="mt-3 p-3 rounded-lg bg-teal-500/10 border border-teal-500/20 text-teal-300 text-[11px] text-center leading-relaxed">
                Pembayaran modul mandiri memerlukan verifikasi admin. Pembelian tersedia setelah layanan pesanan dan penerbitan akses modul diaktifkan; akses tidak diberikan hanya dari pengiriman bukti transfer.
              </div>
            )}

            <p className="text-xs text-slate-400 text-center mt-4 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4 mr-1.5 text-emerald-400" /> Data Anda aman dan terenkripsi
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <div className="bg-[var(--color-bg)] min-h-screen">
      <Suspense
        fallback={
          <div className="flex items-center justify-center min-h-screen text-slate-500">
            Memuat...
          </div>
        }
      >
        <CheckoutForm />
      </Suspense>
    </div>
  );
}

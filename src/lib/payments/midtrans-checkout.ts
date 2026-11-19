/** Client-safe contracts only. No credentials, privileged imports or raw receipt types. */
export type MidtransReviewReason = 'legacy_ownership_unverified' | 'financial_provenance_invalid' | 'source_unavailable' | 'source_reserved' | 'scope_mismatch' | 'account_configuration_changed' | 'provider_identity_mismatch' | 'provider_status_unknown' | 'amount_mismatch' | 'whole_session_closure_unproven' | 'material_fulfillment_pending' | 'placement_requires_review';
export interface MidtransPricingDTO { catalogAmount: number; creditAmount: number; ruleVersion: 'verified-package-difference-v1'; sourceOrderId: string | null }
export interface MidtransPaymentDTO {
  contractVersion: 2; provider: 'midtrans'; environment: 'sandbox'; orderId: string; programId: string;
  orderKind: 'modular' | 'bundle'; tierType: 'junior' | 'expert' | 'complete'; amount: number; currency: 'IDR'; pricing: MidtransPricingDTO;
  paymentState: 'awaiting_payment' | 'received' | 'needs_review' | 'closed'; materialState: 'unavailable' | 'available'; placementState: 'not_applicable' | 'pending' | 'active';
  canPay: boolean; canReconcile: boolean;
  instructions: { mode: 'snap'; token: string; redirectUrl: string; clientKey: string } | null;
  reviewReason: MidtransReviewReason | null;
}
export interface MidtransQuoteDTO {
  contractVersion: 2; provider: 'midtrans'; environment: 'sandbox'; programId: string; programName: string;
  orderKind: 'modular' | 'bundle'; tierType: 'junior' | 'expert' | 'complete'; tierLabel: string; moduleIds: string[];
  items: { moduleId: string; programId: string; title: string; priceIdr: number; sortOrder: number }[];
  amount: number; currency: 'IDR'; pricing: MidtransPricingDTO; quoteHash: string; eligible: boolean; reviewReason: MidtransReviewReason | null;
}

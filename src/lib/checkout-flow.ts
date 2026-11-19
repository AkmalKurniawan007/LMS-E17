import { parseMarketingQueryParams } from '@/lib/marketing-return-path'
import { isValidUuid } from '@/lib/modular-checkout'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
export function isCheckoutReadReceipt(value: unknown): value is { data: unknown; error: null } {
  return record(value) && value.error === null && Object.hasOwn(value, 'data')
}
export function parseCheckoutQuery(search: URLSearchParams | { forEach(cb: (v: string, k: string) => void): void }) {
  const selection = parseMarketingQueryParams(search)
  const seen = new Set<string>()
  let repeated = false
  search.forEach((_value, key) => {
    const lower = key.toLowerCase()
    if (lower === 'program' || lower === 'tier') {
      if (seen.has(lower)) repeated = true
      seen.add(lower)
    }
  })
  const aliases: Record<string, string> = { junior: 'junior', self_paced: 'junior', expert: 'expert', mentoring: 'expert', complete: 'complete', bootcamp: 'complete' }
  const tier = selection.tier && Object.hasOwn(aliases, selection.tier) ? aliases[selection.tier] : selection.tier || 'complete'
  const invalidSelection = repeated || selection.isSelectionInvalid || (selection.tier !== null && !Object.hasOwn(aliases, selection.tier)) || !['junior', 'expert', 'complete'].includes(tier)
    || (selection.hasSelection && (selection.tier === null || tier !== 'junior'))
  return { program: selection.program, tier, modules: selection.modules, invalidSelection }
}

/** Relative navigation only; caller must not coerce truthy or missing receipts. */
export function isCheckoutCreated(value: unknown): value is { success: true; orderId: string } {
  return record(value) && value.success === true && isValidUuid(value.orderId) && value.orderId === value.orderId.trim()
}

export interface CheckoutProgramData {
  id: string
  slug?: string
  name: string
  description?: string
  tiers: Array<{ tier_type: string; label: string; price: number; original_price?: number; features?: string[] }>
}
export function readCheckoutProgram(receipt: unknown): CheckoutProgramData | null {
  if (!isCheckoutReadReceipt(receipt) || !record(receipt.data)) return null
  const p = receipt.data
  if (!isValidUuid(p.id) || p.is_active !== true || typeof p.name !== 'string' || !p.name.trim() || !Array.isArray(p.tiers)) return null
  const tiers: CheckoutProgramData['tiers'] = []
  const seen = new Set<string>()
  for (const tier of p.tiers) {
    if (!record(tier)) return null
    if (tier.is_active === false) continue
    if (tier.is_active !== true || typeof tier.tier_type !== 'string' || !['junior', 'expert', 'complete'].includes(tier.tier_type)
      || seen.has(tier.tier_type) || typeof tier.label !== 'string' || !tier.label.trim()
      || typeof tier.price !== 'number' || !Number.isSafeInteger(tier.price) || tier.price < 0
      || (tier.original_price !== undefined && (typeof tier.original_price !== 'number' || !Number.isSafeInteger(tier.original_price) || tier.original_price < 0))
      || (tier.features !== undefined && (!Array.isArray(tier.features) || !tier.features.every(v => typeof v === 'string')))) return null
    seen.add(tier.tier_type)
    tiers.push({ tier_type: tier.tier_type, label: tier.label, price: tier.price, original_price: tier.original_price as number | undefined, features: tier.features as string[] | undefined })
  }
  if (!tiers.length) return null
  return { id: p.id.toLowerCase(), slug: typeof p.slug === 'string' ? p.slug : undefined, name: p.name, description: typeof p.description === 'string' ? p.description : undefined, tiers }
}

export function isManualCheckoutMethod(value: unknown): boolean {
  return typeof value === 'string' && ['manual_transfer', 'transfer', 'bank_transfer', 'ewallet'].includes(value)
}
export interface ManualPaymentAccount {
  id: string
  method_type: string
  is_active: boolean
  provider_name: string
  account_number: string
  account_holder: string
  instructions?: string | null
}
/** Exact destination only. Never invent an account from whichever row comes first. */
export function resolveManualPaymentAccount(order: unknown, accounts: unknown): ManualPaymentAccount | null {
  if (!record(order) || !isManualCheckoutMethod(order.payment_method) || !Array.isArray(accounts)) return null
  let bound: string | null = null
  if (order.payment_account_id !== undefined && order.payment_account_id !== null) {
    if (!isValidUuid(order.payment_account_id)) return null
    bound = order.payment_account_id.toLowerCase()
  } else if (typeof order.notes === 'string') {
    if ((order.notes.match(/Selected account:/gi) || []).length !== 1) return null
    const match = /^Selected account:\s*([0-9a-f-]{36})(?:\s|$)/i.exec(order.notes)
    if (!match || !isValidUuid(match[1])) return null
    bound = match[1].toLowerCase()
  }
  if (!bound) return null
  const matches = accounts.filter(a => record(a) && typeof a.id === 'string' && a.id.toLowerCase() === bound)
  if (matches.length !== 1) return null
  const a = matches[0]
  if (a.is_active !== true || !['bank_transfer', 'ewallet'].includes(a.method_type)
    || (['bank_transfer', 'ewallet'].includes(order.payment_method as string) && a.method_type !== order.payment_method)
    || !['provider_name', 'account_number', 'account_holder'].every(k => typeof a[k] === 'string' && a[k].trim())
    || (a.instructions !== undefined && a.instructions !== null && typeof a.instructions !== 'string')) return null
  return { id: a.id.toLowerCase(), method_type: a.method_type, is_active: true, provider_name: a.provider_name, account_number: a.account_number, account_holder: a.account_holder, instructions: a.instructions || null }
}
export function getCheckoutPaymentState(order: unknown): 'access_ready' | 'access_review' | 'pending' | 'cancelled' | 'rejected' | 'refunded' | 'expired' | 'unknown' {
  if (!record(order)) return 'unknown'
  if (order.status === 'paid' || order.status === 'confirmed') return order.access_granted === true ? 'access_ready' : 'access_review'
  switch (order.status) {
    case 'pending': case 'cancelled': case 'rejected': case 'refunded': case 'expired': return order.status
    default: return 'unknown'
  }
}

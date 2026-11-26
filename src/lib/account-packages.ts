/**
 * src/lib/account-packages.ts
 * Pure summary of the buyer's packages for the account page, built from the same
 * owner-only projection as "Kelas Saya" (getOwnedLearnerCards), so both pages agree.
 */

export type AccountPackageStatus =
  | 'active'      // paid/confirmed, material available
  | 'processing'  // payment received, access still being prepared
  | 'pending'     // waiting for payment or manual verification
  | 'review'      // payment needs admin review
  | 'rejected'
  | 'cancelled'
  | 'closed'
  | 'unknown'

export interface AccountPackageItem {
  id: string
  programName: string | null
  tierType: string
  tierLabel: string | null
  status: AccountPackageStatus
  orderedAt: string | null
  expiresAt: string | null
  className: string | null
  /** Expert/complete/bootcamp paid, but the admin has not placed the buyer in a class yet. */
  awaitingClass: boolean
}

const CLASS_TIERS = new Set(['expert', 'complete', 'bootcamp'])
const STATUS_RANK: Record<AccountPackageStatus, number> = {
  active: 0, processing: 1, pending: 2, review: 3, unknown: 4, rejected: 5, cancelled: 6, closed: 7,
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null)
const list = (v: unknown): any[] => (Array.isArray(v) ? v : [])

function orderStatus(order: any): AccountPackageStatus {
  if (order?.canonical) {
    const payment = order.canonicalPayment
    if (!payment) return 'unknown'
    if (payment.paymentState === 'received') return payment.materialState === 'available' ? 'active' : 'processing'
    if (payment.paymentState === 'awaiting_payment') return 'pending'
    if (payment.paymentState === 'needs_review') return 'review'
    if (payment.paymentState === 'closed') return 'closed'
    return 'unknown'
  }
  switch (order?.status) {
    case 'paid':
    case 'confirmed':
      return 'active'
    case 'pending':
      return 'pending'
    case 'rejected':
      return 'rejected'
    case 'cancelled':
      return 'cancelled'
    default:
      return 'unknown'
  }
}

export function summarizeAccountPackages(projection: unknown): AccountPackageItem[] {
  const p = projection && typeof projection === 'object' ? (projection as Record<string, unknown>) : {}
  const orders = list(p.orders)
  const videos = list(p.videos)
  const enrollments = list(p.enrollments)
  const programs = list(p.programs)
  const grants = list(p.grants)

  const programOf = (id: unknown) => programs.find((m) => m && m.id === id)
  const classFor = (programId: unknown): string | null => {
    const lmsId = programOf(programId)?.lms_program_id
    if (!lmsId) return null
    const enrollment = enrollments.find((e) => {
      const batch = Array.isArray(e?.batches) ? e.batches[0] : e?.batches
      return batch?.program_id === lmsId && e?.tier
    })
    const batch = Array.isArray(enrollment?.batches) ? enrollment.batches[0] : enrollment?.batches
    return enrollment ? str(batch?.name) ?? '' : null
  }

  const items: AccountPackageItem[] = []
  const coveredPrograms = new Set<string>()

  for (const order of orders) {
    if (!order || typeof order.id !== 'string') continue
    const status = orderStatus(order)
    const tierType = str(order.order_kind) === 'modular' ? 'modular' : str(order.tier_type) ?? 'junior'
    let expiresAt: string | null = null
    let className: string | null = null
    if (status === 'active') {
      coveredPrograms.add(order.program_id)
      if (tierType === 'modular') {
        expiresAt = str(grants.find((g) => g?.checkout_order_id === order.id)?.expires_at)
      } else {
        expiresAt = str(videos.find((v) => v?.program_id === order.program_id)?.expires_at)
        if (CLASS_TIERS.has(tierType)) className = classFor(order.program_id)
      }
    }
    items.push({
      id: order.id,
      programName: str(order.program_name) ?? str(programOf(order.program_id)?.name),
      tierType,
      tierLabel: str(order.tier_label),
      status,
      orderedAt: str(order.created_at),
      expiresAt,
      className,
      awaitingClass: status === 'active' && CLASS_TIERS.has(tierType) && className === null,
    })
  }

  // Video access granted without an order on file (e.g. by the admin).
  for (const video of videos) {
    if (!video || typeof video.program_id !== 'string' || coveredPrograms.has(video.program_id)) continue
    coveredPrograms.add(video.program_id)
    items.push({
      id: `va-${video.program_id}`,
      programName: str(programOf(video.program_id)?.name),
      tierType: str(video.tier) ?? 'junior',
      tierLabel: null,
      status: 'active',
      orderedAt: str(video.granted_at),
      expiresAt: str(video.expires_at),
      className: null,
      awaitingClass: false,
    })
  }

  return items.sort((a, b) => {
    const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status]
    if (rank !== 0) return rank
    return (Date.parse(b.orderedAt ?? '') || 0) - (Date.parse(a.orderedAt ?? '') || 0)
  })
}

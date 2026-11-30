import { TIER_LABELS } from './access-tier'

export const FINAL_PROJECT_PACKAGE_ONLY = 'Proyek akhir BNSP khusus peserta Paket 3.'

export function canSubmitFinalProject(tier: unknown): boolean {
  return tier === 'complete' || tier === 'bootcamp'
}

export type MentoringPackage = 'expert' | 'complete'

export function mentoringPackage(tier: unknown): MentoringPackage | null {
  if (tier === 'expert') return 'expert'
  return canSubmitFinalProject(tier) ? 'complete' : null
}

export const MENTORING_PACKAGE_LABELS: Record<MentoringPackage, string> = {
  expert: `Paket 2 · ${TIER_LABELS.expert}`,
  complete: `Paket 3 · ${TIER_LABELS.complete}`,
}

export function mentoringPackageLabel(tier: unknown): string | null {
  const pkg = mentoringPackage(tier)
  return pkg ? MENTORING_PACKAGE_LABELS[pkg] : null
}

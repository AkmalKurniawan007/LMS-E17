'use client'

import { MENTORING_PACKAGE_LABELS, type MentoringPackage } from '@/lib/mentoring-package'

export type PackageFilter = 'all' | MentoringPackage

export function MentoringPackageFilter({ value, onChange }: { value: PackageFilter; onChange: (value: PackageFilter) => void }) {
  return (
    <select aria-label="Filter paket" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={value} onChange={e => onChange(e.target.value as PackageFilter)}>
      <option value="all">Semua paket</option>
      <option value="expert">{MENTORING_PACKAGE_LABELS.expert}</option>
      <option value="complete">{MENTORING_PACKAGE_LABELS.complete}</option>
    </select>
  )
}

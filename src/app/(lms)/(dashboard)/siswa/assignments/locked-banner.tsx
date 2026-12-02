import { ArrowUpRight, Lock } from 'lucide-react'
import { UPGRADE_URL } from '@/components/bnsp/BnspLockedBanner'

export function ClassFeatureLockedBanner({ feature }: { feature: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3 text-amber-900">
        <Lock aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <h2 className="font-bold">{feature} Terkunci</h2>
          <p className="text-sm">Khusus Pro Bootcamp. Upgrade ke Paket 3 untuk membuka fitur ini.</p>
        </div>
      </div>
      <a href={UPGRADE_URL} target="_blank" rel="noopener noreferrer"
        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-800">
        Upgrade Paket <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
      </a>
    </div>
  )
}

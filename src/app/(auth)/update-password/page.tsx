import type { Metadata } from 'next'
import { Suspense } from 'react'
import UpdatePasswordForm from './update-password-form'

// The URL contains a one-time proof: do not leak it through referrers or indexing.
export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } }

export default function UpdatePasswordPage() {
  return (
    <Suspense fallback={<div className="text-center text-sm mt-8 text-slate-500">Memuat...</div>}>
      <UpdatePasswordForm />
    </Suspense>
  )
}

import type { Metadata } from 'next'
import { Suspense } from 'react'
import { MarketingUpdatePasswordForm } from '@/app/(auth)/update-password/update-password-form'

// The email URL contains a one-time proof.
export const metadata: Metadata = { referrer: 'no-referrer', robots: { index: false, follow: false } }

export default function MarketingResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <MarketingUpdatePasswordForm />
    </Suspense>
  )
}

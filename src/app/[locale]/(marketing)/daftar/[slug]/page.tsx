import { notFound } from 'next/navigation'
import { getPublicRegistrationForm } from '@/lib/registration-public.server'
import RegistrationFormClient from './registration-form-client'
import { prepareUploadAction, startSubmissionAction, submitRegistrationAction } from './actions'

export const dynamic = 'force-dynamic'

export default async function RegistrationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const form = await getPublicRegistrationForm(slug)
  if (!form) notFound()
  if (!form.isOpen) {
    return <main className="mx-auto max-w-3xl px-4 py-16"><h1 className="text-2xl font-semibold">Pendaftaran ditutup</h1></main>
  }
  return <RegistrationFormClient definition={form.definition} headerImageUrl={form.headerImageUrl}
    startSubmissionAction={startSubmissionAction} prepareUploadAction={prepareUploadAction}
    submitRegistrationAction={submitRegistrationAction} />
}

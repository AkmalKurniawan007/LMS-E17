import Link from 'next/link'
import { listResponses } from './actions'
import { ResponseList } from './response-list'

export default async function AdminFormResponsesPage({ params }: { params: Promise<{ formId: string }> }) {
  const { formId } = await params
  const initial = await listResponses(formId)

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8">
      <header className="space-y-3 border-b border-slate-200 pb-5">
        <nav aria-label="Navigasi form" className="flex flex-wrap gap-x-5 text-sm font-medium text-e17-navy">
          <Link href="/admin/forms" className="py-3 underline underline-offset-4">Daftar form</Link>
          {initial.ok && <Link href={`/admin/forms/${formId}`} className="py-3 underline underline-offset-4">Edit form</Link>}
        </nav>
        <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Jawaban Pendaftaran</h1>
        {initial.ok && <p className="break-words text-slate-700">{initial.title}</p>}
      </header>
      {initial.ok ? <ResponseList key={formId} formId={formId} initial={initial} /> : (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{initial.error}</p>
      )}
    </div>
  )
}

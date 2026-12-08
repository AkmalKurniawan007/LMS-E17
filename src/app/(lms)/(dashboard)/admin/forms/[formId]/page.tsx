import Link from 'next/link'
import { getForm } from '../actions'
import EditorClient from './editor-client'

export default async function AdminFormEditorPage({ params }: { params: Promise<{ formId: string }> }) {
  const { formId } = await params
  const result = await getForm(formId)

  return <div className="mx-auto max-w-6xl space-y-6 pb-8">
    <header className="space-y-2 border-b border-slate-200 pb-5">
      <nav aria-label="Navigasi form" className="flex flex-wrap gap-x-5 text-sm font-medium text-e17-navy">
        <Link href="/admin/forms" className="py-3 underline underline-offset-4">Daftar form</Link>
        {result.ok && <Link href={`/admin/forms/${result.definition.id}/responses`} className="py-3 underline underline-offset-4">Lihat jawaban</Link>}
      </nav>
      <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Edit Form Pendaftaran</h1>
    </header>
    {result.ok ? <EditorClient key={result.definition.id} definition={result.definition} headerImageUrl={result.headerImageUrl} /> : (
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{result.error}</p>
    )}
  </div>
}

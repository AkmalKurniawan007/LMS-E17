import Link from 'next/link'
import { listForms } from './actions'
import { CopyRegistrationLink, CreateRegistrationForm } from './[formId]/editor-client'

const linkClass = 'inline-flex min-h-11 items-center text-sm font-medium text-e17-navy underline underline-offset-4'

export default async function AdminFormsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const { page: requestedPage } = await searchParams
  const page = typeof requestedPage === 'string' && /^[1-9]\d{0,7}$/.test(requestedPage) ? Number(requestedPage) : 1
  const result = await listForms(page)

  return <div className="mx-auto max-w-6xl space-y-6 pb-8">
    <header className="space-y-2 border-b border-slate-200 pb-5">
      <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Form Pendaftaran</h1>
      <p className="text-sm text-slate-600">Kelola formulir Bootcamp, bagikan tautannya, dan lihat jawaban yang masuk.</p>
    </header>
    {result.ok ? <>
      <CreateRegistrationForm />
      {result.forms.length ? <ul className="space-y-3" aria-label="Daftar form pendaftaran">
        {result.forms.map(form => <li key={form.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <h2 className="min-w-0 break-words text-lg font-semibold text-e17-dark">{form.title}</h2>
            <span className={`rounded-full px-2.5 py-1 text-sm font-medium ${form.is_open ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-800'}`}>
              {form.is_open ? 'Buka' : 'Tutup'}
            </span>
            <span className="text-sm text-slate-600">{form.responseCount} jawaban</span>
          </div>
          <CopyRegistrationLink path={`/daftar/${form.slug}`} />
          <div className="flex flex-wrap gap-x-5">
            <Link className={linkClass} href={`/admin/forms/${form.id}`} aria-label={`Edit form: ${form.title}`}>Edit form</Link>
            <Link className={linkClass} href={`/admin/forms/${form.id}/responses`} aria-label={`Lihat jawaban: ${form.title}`}>Lihat jawaban</Link>
          </div>
        </li>)}
      </ul> : <p className="rounded-xl border border-slate-200 bg-white p-4 text-slate-600">
        {page === 1 ? 'Belum ada form pendaftaran.' : 'Tidak ada form di halaman ini.'}
      </p>}
      {(page > 1 || result.hasNext) && <nav aria-label="Halaman daftar form" className="flex flex-wrap items-center gap-x-5 text-sm text-slate-600">
        {page > 1 && <Link className={linkClass} href={`/admin/forms?page=${page - 1}`}>Sebelumnya</Link>}
        <span>Halaman {page}</span>
        {result.hasNext && <Link className={linkClass} href={`/admin/forms?page=${page + 1}`}>Selanjutnya</Link>}
      </nav>}
    </> : <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">{result.error}</p>}
  </div>
}

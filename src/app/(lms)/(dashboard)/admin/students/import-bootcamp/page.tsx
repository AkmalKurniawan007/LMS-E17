import Link from 'next/link'
import { ArrowLeft, FileSpreadsheet } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { BootcampImportForm } from './import-form'

export const maxDuration = 60

export default async function AdminBootcampImportPage() {
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return <p role="alert">Halaman ini hanya tersedia untuk Admin.</p>

  const { data, error } = await auth.sessionClient.from('batches').select('id, name')
    .order('created_at', { ascending: false })
  const batches = error === null ? data ?? [] : []

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="flex items-center gap-4">
          <Button asChild variant="outline" size="icon" className="h-11 w-11 shrink-0">
            <Link href="/admin/students" aria-label="Kembali ke Manajemen Siswa">
              <ArrowLeft aria-hidden className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Impor Peserta Bootcamp</h1>
            <p className="mt-1 text-sm text-slate-600">Daftarkan peserta dari file CSV atau Excel.</p>
          </div>
        </div>
        <Button asChild variant="outline" className="h-11 text-e17-navy">
          <a href="/template_peserta_bootcamp.csv" download>
            <FileSpreadsheet aria-hidden className="mr-2 h-4 w-4" /> Unduh Template CSV
          </a>
        </Button>
      </header>
      {error !== null
        ? <p role="alert" className="card-clean p-5">Daftar batch tidak dapat dimuat. Muat ulang halaman untuk mencoba lagi.</p>
        : <BootcampImportForm batches={batches} />}
    </div>
  )
}

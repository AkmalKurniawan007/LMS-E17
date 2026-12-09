import { redirect } from 'next/navigation'
import { getDocumentSession, readMissingDocuments } from '@/lib/bootcamp-documents.server'
import UploadDocuments from './upload-client'

export default async function BootcampDocumentsPage() {
  const session = await getDocumentSession()
  if (!session) redirect('/login')

  const missing = await readMissingDocuments(session.client)
  if (missing?.length === 0) redirect('/siswa')

  return (
    <section className="mx-auto max-w-3xl space-y-6" aria-labelledby="documents-title">
      <header>
        <h1 id="documents-title" className="text-2xl font-bold text-e17-navy sm:text-3xl">Lengkapi Dokumen</h1>
        <p className="mt-2 text-slate-700">Unggah Pas Foto dan Ijazah Terakhir untuk membuka kelas Bootcamp.</p>
      </header>
      <UploadDocuments initialMissing={missing} />
    </section>
  )
}

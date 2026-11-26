import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { createSignedFileUrl, extractStoragePath } from '@/lib/private-storage.server'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function notFound() {
  return NextResponse.json({ error: 'Sertifikat tidak ditemukan.' }, { status: 404, headers: NO_STORE })
}

// Mengunduh PDF sertifikat privat: pemilik enrollment, admin, atau mentor batch itu.
export async function GET(_request: Request, { params }: { params: Promise<{ certificateId: string }> }) {
  const { certificateId } = await params
  if (!isStrictUuid(certificateId)) return notFound()

  const supabase = await createClient()
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData?.user) {
    return NextResponse.json({ error: 'Silakan login terlebih dahulu.' }, { status: 401, headers: NO_STORE })
  }
  const viewerId = authData.user.id

  const admin = createAdminClient()
  const { data: certificate, error } = await admin
    .from('certificates')
    .select('id, pdf_url, enrollments:enrollment_id ( user_id, batch_id )')
    .eq('id', certificateId)
    .maybeSingle()
  if (error || !certificate) return notFound()

  const enrollment = (Array.isArray(certificate.enrollments) ? certificate.enrollments[0] : certificate.enrollments) as
    | { user_id?: string | null; batch_id?: string | null }
    | null

  const batchId = enrollment?.batch_id
  let allowed = Boolean(enrollment?.user_id) && enrollment?.user_id === viewerId
  if (!allowed) {
    const { data: viewer } = await admin.from('users').select('role').eq('id', viewerId).maybeSingle()
    if (viewer?.role === 'admin') {
      allowed = true
    } else if (viewer?.role === 'mentor' && isStrictUuid(batchId)) {
      const { data: assignment } = await admin
        .from('batch_mentors')
        .select('batch_id')
        .eq('batch_id', batchId)
        .eq('mentor_id', viewerId)
        .maybeSingle()
      allowed = Boolean(assignment)
    }
  }
  if (!allowed) return notFound()

  const objectPath = extractStoragePath('certificates', certificate.pdf_url)
  if (!objectPath) return notFound()
  const signedUrl = await createSignedFileUrl('certificates', objectPath, 60)
  if (!signedUrl) return notFound()
  return NextResponse.redirect(signedUrl, { status: 302, headers: NO_STORE })
}

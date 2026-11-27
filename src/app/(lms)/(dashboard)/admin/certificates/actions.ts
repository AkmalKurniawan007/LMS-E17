'use server'

import { headers } from 'next/headers'
import { createAdminClient } from '@/utils/supabase/admin'
import { isStrictUuid, verifyAdminSensitiveRead } from '@/lib/sensitive-read-auth.server'
import { extractStoragePath } from '@/lib/private-storage.server'
import {
  certificateTemplatePath,
  certificateVerifyUrl,
  renderCertificatePdf,
} from '@/lib/certificate-pdf.server'

const ADMIN_ONLY = 'Akses ditolak: hanya admin yang dapat mengelola sertifikat.'
const MAX_BATCH_SIZE = 500

type RpcError = { code?: string; message?: string } | null

/** Pesan RPC dari migrasi (bahasa Indonesia, tanpa data sensitif) diteruskan; selain itu pesan umum. */
function rpcMessage(error: RpcError, fallback: string): string {
  const known = new Set(['42501', '23514', '22023', 'P0002'])
  return error?.code && known.has(error.code) && error.message ? error.message : fallback
}

async function siteOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (configured) {
    try {
      return new URL(configured).origin
    } catch {
      // lanjut ke header permintaan
    }
  }
  const h = await headers()
  const host = h.get('x-forwarded-host') ?? h.get('host')
  const proto = h.get('x-forwarded-proto') ?? (host?.startsWith('localhost') ? 'http' : 'https')
  if (host && /^[A-Za-z0-9.-]+(:\d+)?$/.test(host)) return `${proto === 'http' ? 'http' : 'https'}://${host}`
  return 'http://localhost:3000'
}

type IssuedCertificate = {
  created: boolean
  certificate_id: string
  certificate_number: string
  verification_code: string
  pdf_path: string
  status: string
  student_name: string
}

function parseIssued(data: unknown): IssuedCertificate | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  if (!isStrictUuid(d.certificate_id) || typeof d.certificate_number !== 'string' || typeof d.verification_code !== 'string') {
    return null
  }
  return {
    created: d.created === true,
    certificate_id: d.certificate_id,
    certificate_number: d.certificate_number,
    verification_code: d.verification_code,
    pdf_path: typeof d.pdf_path === 'string' ? d.pdf_path : '',
    status: typeof d.status === 'string' ? d.status : '',
    student_name: typeof d.student_name === 'string' && d.student_name.trim() ? d.student_name.trim() : 'Peserta',
  }
}

export type IssueCertificatesResult = {
  ok: boolean
  error: string | null
  issued: number
  repaired: number
  skipped: number
  failed: { name: string; reason: string }[]
}

/**
 * Terbitkan sertifikat untuk SEMUA peserta berstatus lulus di batch.
 * - Nomor, kode verifikasi, dan baris sertifikat dibuat RPC admin_issue_certificate (satu per enrollment,
 *   nomor dari generate_certificate_number, tercatat di audit_logs).
 * - PDF ber-QR dibuat di server lalu disimpan ke bucket privat certificates.
 * - Sertifikat yang sudah ada tidak digandakan; bila PDF-nya hilang (unggahan sebelumnya gagal) dibuat ulang.
 */
export async function issueBatchCertificates(batchId: string): Promise<IssueCertificatesResult> {
  const result: IssueCertificatesResult = { ok: false, error: null, issued: 0, repaired: 0, skipped: 0, failed: [] }
  if (!isStrictUuid(batchId)) return { ...result, error: 'Batch tidak valid.' }
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ...result, error: ADMIN_ONLY }

  const admin = createAdminClient()
  const { data: batch, error: batchError } = await admin
    .from('batches')
    .select('id, certificate_template_url')
    .eq('id', batchId)
    .maybeSingle()
  if (batchError || !batch) return { ...result, error: 'Batch tidak ditemukan.' }

  const templatePath = certificateTemplatePath(batch.certificate_template_url, process.env.NEXT_PUBLIC_SUPABASE_URL)
  if (!templatePath) return { ...result, error: 'Unggah template sertifikat (JPG) untuk batch ini terlebih dahulu.' }

  const { data: enrollments, error: enrollError } = await admin
    .from('enrollments')
    .select('id')
    .eq('batch_id', batchId)
    .eq('status', 'lulus')
    .limit(MAX_BATCH_SIZE)
  if (enrollError || !Array.isArray(enrollments)) return { ...result, error: 'Daftar peserta lulus belum dapat dimuat.' }
  if (enrollments.length === 0) return { ...result, error: 'Belum ada peserta berstatus lulus di batch ini.' }

  const { data: templateBlob, error: templateError } = await admin.storage.from('certificate-templates').download(templatePath)
  if (templateError || !templateBlob) return { ...result, error: 'Template sertifikat tidak dapat dibaca.' }
  const templateJpeg = new Uint8Array(await templateBlob.arrayBuffer())

  const origin = await siteOrigin()

  for (const enrollment of enrollments) {
    if (!isStrictUuid(enrollment.id)) continue
    const { data, error } = await auth.sessionClient.rpc('admin_issue_certificate', { p_enrollment_id: enrollment.id })
    const cert = error ? null : parseIssued(data)
    if (!cert) {
      result.failed.push({ name: 'Peserta', reason: rpcMessage(error, 'Sertifikat gagal dibuat.') })
      continue
    }
    if (cert.status !== 'valid') {
      result.skipped += 1 // sudah dicabut: tidak dibuat ulang
      continue
    }

    const objectPath = extractStoragePath('certificates', cert.pdf_path)
    if (!objectPath) {
      result.skipped += 1
      continue
    }

    if (!cert.created) {
      const slash = objectPath.lastIndexOf('/')
      const folder = slash >= 0 ? objectPath.slice(0, slash) : ''
      const fileName = objectPath.slice(slash + 1)
      const { data: listed, error: listError } = await admin.storage.from('certificates').list(folder, { search: fileName, limit: 10 })
      if (listError) {
        result.failed.push({ name: cert.student_name, reason: 'Berkas PDF tidak dapat diperiksa.' })
        continue
      }
      if (Array.isArray(listed) && listed.some((o) => o.name === fileName)) {
        result.skipped += 1
        continue
      }
    }

    try {
      const pdf = await renderCertificatePdf({
        studentName: cert.student_name,
        certificateNumber: cert.certificate_number,
        verifyUrl: certificateVerifyUrl(origin, cert.verification_code),
        templateJpeg,
      })
      const { error: uploadError } = await admin.storage
        .from('certificates')
        .upload(objectPath, pdf, { contentType: 'application/pdf', upsert: !cert.created })
      if (uploadError) throw uploadError
      if (cert.created) result.issued += 1
      else result.repaired += 1
    } catch {
      result.failed.push({
        name: cert.student_name,
        reason: 'PDF gagal dibuat/diunggah. Nomor sudah tercatat; tekan Terbitkan lagi untuk mengulang PDF.',
      })
    }
  }

  result.ok = result.failed.length === 0
  return result
}

/** Cabut sertifikat lewat RPC admin_revoke_certificate (cek admin + audit_logs di database). */
export async function revokeCertificate(certificateId: string, reason: string): Promise<{ ok: boolean; error: string | null }> {
  if (!isStrictUuid(certificateId)) return { ok: false, error: 'Sertifikat tidak valid.' }
  const cleanReason = typeof reason === 'string' ? reason.trim() : ''
  if (cleanReason.length < 3 || cleanReason.length > 500) {
    return { ok: false, error: 'Alasan pencabutan wajib diisi (3-500 karakter).' }
  }
  const auth = await verifyAdminSensitiveRead()
  if (!auth.ok) return { ok: false, error: ADMIN_ONLY }
  const { error } = await auth.sessionClient.rpc('admin_revoke_certificate', {
    p_certificate_id: certificateId,
    p_reason: cleanReason,
  })
  if (error) return { ok: false, error: rpcMessage(error, 'Pencabutan sertifikat gagal.') }
  return { ok: true, error: null }
}

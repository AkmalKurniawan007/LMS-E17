import 'server-only'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'

export type CertificatePdfInput = {
  studentName: string
  certificateNumber: string
  verifyUrl: string
  /** Template JPG lanskap A4 (297 x 210 mm). */
  templateJpeg: Uint8Array
}

/** Tata letak sama dengan versi lama di browser: nama di tengah, nomor kiri bawah, QR kanan bawah. */
export async function renderCertificatePdf(input: CertificatePdfInput): Promise<Uint8Array> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  doc.addImage(input.templateJpeg, 'JPEG', 0, 0, 297, 210)

  doc.setFontSize(36)
  doc.setTextColor(0, 0, 0)
  doc.text(input.studentName, 297 / 2, 110, { align: 'center' })

  doc.setFontSize(12)
  doc.setTextColor(100, 100, 100)
  doc.text(`No: ${input.certificateNumber}`, 20, 190)

  const qrDataUrl = await QRCode.toDataURL(input.verifyUrl, { margin: 1 })
  doc.addImage(qrDataUrl, 'PNG', 247, 160, 30, 30)

  return new Uint8Array(doc.output('arraybuffer'))
}

/** URL verifikasi publik yang dicetak sebagai QR. */
export function certificateVerifyUrl(origin: string, verificationCode: string): string {
  return `${origin.replace(/\/+$/, '')}/verify/${encodeURIComponent(verificationCode)}`
}

const TEMPLATE_PATH = /^\/storage\/v1\/object\/public\/certificate-templates\/(.+)$/

/**
 * Path objek template dari URL publik bucket certificate-templates di proyek Supabase ini.
 * URL lain ditolak supaya server tidak mengunduh alamat sembarang.
 */
export function certificateTemplatePath(templateUrl: string | null | undefined, supabaseUrl: string | undefined): string | null {
  if (typeof templateUrl !== 'string' || !templateUrl.trim() || !supabaseUrl) return null
  let url: URL
  let base: URL
  try {
    url = new URL(templateUrl.trim())
    base = new URL(supabaseUrl)
  } catch {
    return null
  }
  if (url.origin !== base.origin) return null
  const match = url.pathname.match(TEMPLATE_PATH)
  if (!match) return null
  let path: string
  try {
    path = decodeURIComponent(match[1])
  } catch {
    return null
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._()/-]{0,511}$/.test(path) || path.includes('..') || path.includes('//')) return null
  return path
}

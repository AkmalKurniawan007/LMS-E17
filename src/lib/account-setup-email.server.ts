import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { sendEmail } from '@/lib/email-service'
import { configuredRecoveryOrigin, validRecoveryProof } from '@/lib/password-recovery'

type Delivery = 'sent' | 'failed'

export function accountSetupMessage(delivery: Delivery, email: string) {
  return delivery === 'sent'
    ? `Akun dibuat. Email untuk membuat kata sandi sudah dikirim ke ${email}.`
    : "Akun dibuat, tetapi email belum terkirim. Minta pemilik akun memilih 'Lupa kata sandi?' di halaman masuk LMS."
}

export async function sendAccountSetupEmail(admin: SupabaseClient['auth']['admin'], userId: string, email: string): Promise<Delivery> {
  const origin = configuredRecoveryOrigin(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV)
  if (!origin || !userId) return 'failed'

  try {
    const { data, error } = await admin.generateLink({ type: 'recovery', email })
    const token = data?.properties?.hashed_token
    if (error !== null || data.user?.id !== userId || !validRecoveryProof(token)) return 'failed'

    const link = new URL('/update-password', origin)
    link.search = new URLSearchParams({ token_hash: token, type: 'recovery', context: 'lms', locale: 'id', flow: 'setup' }).toString()
    const intro = 'Akun E17 Course Anda sudah dibuat. Buat kata sandi agar Anda dapat masuk.'
    const expiry = 'Segera gunakan tautan ini sebelum masa berlakunya habis.'
    const receipt = await sendEmail({
      to: email,
      subject: 'Buat Kata Sandi akun E17 Course',
      logSafe: true,
      text: `${intro}\n\nBuat Kata Sandi: ${link}\n\n${expiry}`,
      html: `<div lang="id" style="font-family:Arial,sans-serif;color:#0F172A">
        <h2>E17 Course</h2><p>${intro}</p>
        <p><a href="${link.href.replaceAll('&', '&amp;')}" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#DCA204;color:#0F172A;font-weight:bold;text-decoration:none">Buat Kata Sandi</a></p>
        <p>${expiry}</p></div>`,
    })
    return receipt.success && receipt.simulated !== true ? 'sent' : 'failed'
  } catch {
    return 'failed'
  }
}

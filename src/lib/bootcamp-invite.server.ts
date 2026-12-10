import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { sendEmail } from '@/lib/email-service'
import { configuredRecoveryOrigin, validRecoveryProof } from '@/lib/password-recovery'
import { isStrictUuid } from '@/lib/sensitive-read-auth.server'
import { createAdminClient } from '@/utils/supabase/admin'

export const bootcampInviteKey = 'e17_bootcamp_invite'
type AuthAdmin = ReturnType<typeof createAdminClient>['auth']['admin']

export function markedBootcampStudents(session: SupabaseClient) {
  // Tabel penanda hanya memberikan izin baca ke sesi authenticated, bukan service_role.
  return session.from('bootcamp_document_requirements')
    .select('enrollment_id, user_id, enrollments!inner(user_id, users!inner(full_name))')
    .eq('enrollments.status', 'aktif').eq('enrollments.tier', 'bootcamp')
    .eq('enrollments.enrollment_source', 'bulk_import').eq('enrollments.users.role', 'siswa')
}

export async function readPendingBootcampInvite(admin: AuthAdmin, userId: string) {
  const account = await admin.getUserById(userId)
  if (account.error?.code === 'user_not_found') return null
  if (account.error !== null || account.data.user?.id !== userId) throw new Error('Status undangan tidak dapat diperiksa.')
  const user = account.data.user
  const state = user.app_metadata[bootcampInviteKey]
  return (state === 'pending' || state === 'failed') && user.email ? { email: user.email, state } : null
}

async function deliverInvite(admin: AuthAdmin, userId: string, email: string): Promise<boolean> {
  const origin = configuredRecoveryOrigin(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV)
  if (!origin) return false

  try {
    const generated = await admin.generateLink({ type: 'recovery', email })
    const token = generated.data?.properties?.hashed_token
    if (generated.error !== null || generated.data.user?.id !== userId || !validRecoveryProof(token)) return false

    const link = new URL('/update-password', origin)
    link.search = new URLSearchParams({ token_hash: token, type: 'recovery', context: 'lms', locale: 'id', flow: 'bootcamp' }).toString()
    const header = 'E17 Course / Bootcamp'
    const intro = 'Akun peserta Bootcamp Anda di E17 Course sudah dibuat. Buat kata sandi Anda agar dapat masuk.'
    const expiry = 'Segera gunakan tautan ini sebelum masa berlakunya habis.'
    const receipt = await sendEmail({
      to: email,
      subject: 'Buat kata sandi akun Bootcamp E17 Course',
      logSafe: true,
      text: `${header}\n\n${intro}\n\nBuat Kata Sandi: ${link}\n\n${expiry}`,
      html: `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" lang="id" style="background:#F3F4F6;color:#0F172A;font-family:Arial,sans-serif">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;text-align:left">
      <tr><td style="padding:20px 24px;background:#0F172A;color:#FFFFFF;font-size:20px;font-weight:bold">${header}</td></tr>
      <tr><td style="padding:24px;font-size:16px;line-height:1.5">
        <p style="margin:0 0 20px">${intro}</p>
        <p style="margin:0 0 20px"><a href="${link.href.replaceAll('&', '&amp;')}" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#DCA204;color:#0F172A;font-weight:bold;text-decoration:none">Buat Kata Sandi</a></p>
        <p style="margin:0;color:#475569;font-size:14px">${expiry}</p>
      </td></tr>
    </table>
  </td></tr>
</table>`,
    })
    return receipt.success && receipt.simulated !== true
  } catch {
    return false
  }
}

type InviteOutcome = 'ineligible' | 'unavailable' | 'failed' | 'sent' | 'sent_unconfirmed'

export async function sendBootcampPasswordInvite(session: SupabaseClient, userId: string): Promise<InviteOutcome> {
  try {
    const marker = await markedBootcampStudents(session).eq('user_id', userId)
      .eq('enrollments.user_id', userId).limit(1).maybeSingle()
    if (marker.error !== null) return 'unavailable'
    if (!isStrictUuid(marker.data?.enrollment_id)) return 'ineligible'

    const { auth: { admin } } = createAdminClient()
    const invite = await readPendingBootcampInvite(admin, userId)
    if (!invite) return 'ineligible'
    const sent = await deliverInvite(admin, userId, invite.email)
    try {
      // GoTrue merges the key into app_metadata. Re-read on failure to avoid overwriting a confirmed send.
      if (sent || (invite.state === 'pending' && (await readPendingBootcampInvite(admin, userId))?.state === 'pending')) {
        const state = sent ? 'sent' : 'failed'
        const receipt = await admin.updateUserById(userId, { app_metadata: { [bootcampInviteKey]: state } })
        if (sent && (receipt.error !== null || receipt.data.user?.id !== userId || receipt.data.user.app_metadata[bootcampInviteKey] !== state)) {
          return 'sent_unconfirmed'
        }
      }
    } catch {
      if (sent) return 'sent_unconfirmed'
    }
    return sent ? 'sent' : 'failed'
  } catch {
    return 'unavailable'
  }
}

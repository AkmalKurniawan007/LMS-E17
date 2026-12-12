'use server'

import { createAdminClient } from '@/utils/supabase/admin'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import { isEnrollmentTier } from '@/lib/access-tier'
import { accountSetupMessage, sendAccountSetupEmail } from '@/lib/account-setup-email.server'
import { requestPasswordRecovery } from '@/lib/password-recovery.server'

export async function addManualStudent(formData: FormData) {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const fullName = formData.get('full_name') as string
  const email = formData.get('email') as string
  const phone = formData.get('phone_number') as string
  const institution = formData.get('institution') as string
  const address = formData.get('address') as string
  const batchId = formData.get('batch_id') as string
  const tier = formData.get('tier')
  if (!isEnrollmentTier(tier)) {
    return { success: false, error: 'Pilih tier enrollment: expert, complete, atau bootcamp.' }
  }

  if (!fullName || !email || !batchId) {
    return { success: false, error: 'Nama, Email, dan Batch wajib diisi.' }
  }

  const supabaseAdmin = createAdminClient()

  try {
    // 1. Create user in auth.users
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: email.trim(),
      email_confirm: true,
      user_metadata: {
        full_name: fullName.trim(),
        role: 'siswa',
        phone_number: phone?.trim() || null,
        institution: institution?.trim() || null,
        address: address?.trim() || null
      }
    })

    if (authError) throw new Error(authError.message)
    const userId = authData.user.id

    // 2. Ambil data program_id dari batch
    const { data: batchData, error: batchError } = await supabaseAdmin
      .from('batches')
      .select('program_id')
      .eq('id', batchId)
      .single()

    if (batchError || !batchData) {
      throw new Error(`Batch tidak ditemukan: ${batchError?.message || 'Data batch kosong'}`)
    }

    // 3. Create enrollment with 'aktif' status & 'manual_admin' source
    const { error: enrollError } = await supabaseAdmin
      .from('enrollments')
      .insert({
        user_id: userId,
        batch_id: batchId,
        status: 'aktif',
        tier,
        enrollment_source: 'manual_admin'
      })

    if (enrollError) throw new Error(`Gagal mendaftarkan siswa ke batch: ${enrollError.message}`)

    // 3b. Promosikan role ke 'siswa' secara kondisional hanya jika role masih NULL
    // untuk menghindari menimpa peran admin/mentor jika akun sudah ada sebelumnya
    const { data: updatedRoleUsers, error: roleError } = await supabaseAdmin
      .from('users')
      .update({ role: 'siswa' })
      .eq('id', userId)
      .is('role', null)
      .select('id, role')

    if (roleError) {
      throw new Error(`Gagal memperbarui peran siswa: ${roleError.message}`)
    }

    if (!updatedRoleUsers || updatedRoleUsers.length === 0) {
      const { data: existingProfile, error: profileErr } = await supabaseAdmin
        .from('users')
        .select('id, role')
        .eq('id', userId)
        .single()

      if (profileErr || !existingProfile) {
        throw new Error('Profil pengguna tidak ditemukan setelah pendaftaran.')
      }

      if (existingProfile.role === null) {
        throw new Error('Gagal menetapkan peran siswa: peran pengguna tetap tidak terdefinisi.')
      }
    }

    // 4. Berikan akses video materi program batch (tier expert / level video penuh)
    if (batchData?.program_id) {
      await supabaseAdmin
        .from('video_access')
        .upsert({
          user_id: userId,
          program_id: batchData.program_id,
          tier: 'expert',
          is_active: true,
          notes: `Akses video pendaftaran manual admin (tier ${tier})`
        }, { onConflict: 'user_id,program_id' })
    }

    const delivery = await sendAccountSetupEmail(supabaseAdmin.auth.admin, userId, email.trim())
    return { success: true, message: accountSetupMessage(delivery, email.trim()) }
  } catch (error: any) {
    return { success: false, error: error.message || 'Terjadi kesalahan sistem.' }
  }
}

export async function resendActivationEmail(email: string) {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, message: auth.error }

  const address = typeof email === 'string' ? email.trim() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return { success: false, message: 'Email tidak valid.' }

  const state = await requestPasswordRecovery(address, { context: 'lms', locale: 'id' })
  if (state.status === 'request_accepted') {
    return { success: true, message: `Email atur kata sandi dikirim ke ${address} (jika akun terdaftar).` }
  }
  if (state.status === 'rate_limited') {
    return { success: false, message: 'Terlalu sering mengirim email. Mohon tunggu beberapa menit lalu coba lagi.' }
  }
  return { success: false, message: 'Email atur kata sandi belum bisa dikirim. Coba lagi nanti.' }
}

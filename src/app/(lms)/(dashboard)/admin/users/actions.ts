'use server'

import { createAdminClient } from '@/utils/supabase/admin'
import { accountSetupMessage, sendAccountSetupEmail } from '@/lib/account-setup-email.server'
import { logAction } from '@/utils/logger-actions'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'

export async function getAdminAndMentorUsers() {
  try {
    const auth = await verifyMarketingAdmin()
    if (!auth.ok) return { success: false, message: auth.error }

    const supabaseAdmin = createAdminClient()
    const { data: publicUsers, error } = await supabaseAdmin
      .from('users')
      .select('*')
      .in('role', ['admin', 'mentor'])
      .order('created_at', { ascending: false })
      
    if (error) throw error

    // Fetch auth users to see who is banned
    const { data: authUsers, error: authError } = await supabaseAdmin.auth.admin.listUsers()
    if (authError) throw authError

    const bannedUserIds = new Set(
      authUsers.users.filter(u => u.banned_until).map(u => u.id)
    )

    const mappedUsers = publicUsers.map(u => ({
      ...u,
      is_suspended: bannedUserIds.has(u.id)
    }))

    return { success: true, data: mappedUsers }
  } catch (error: any) {
    return { success: false, message: error.message || 'Gagal memuat pengguna.' }
  }
}

export async function createInternalUser(formData: FormData) {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, message: auth.error }

  const email = formData.get('email') as string
  const name = formData.get('name') as string
  const role = formData.get('role') as string // 'admin' or 'mentor'

  if (!email || !name || !role) {
    return { success: false, message: 'Semua field harus diisi.' }
  }

  const ALLOWED_STAFF_ROLES = ['admin', 'mentor'] as const
  if (!ALLOWED_STAFF_ROLES.includes(role as any)) {
    return { success: false, message: 'Role staf tidak valid. Hanya admin atau mentor yang diizinkan.' }
  }

  try {
    const supabaseAdmin = createAdminClient()

    // Create user in Supabase Auth bypassing email verification
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: email.trim(),
      email_confirm: true,
      user_metadata: {
        full_name: name,
        role: role
      }
    })

    if (authError) {
      if (authError.message.includes('already exists')) {
        return { success: false, message: 'Email sudah terdaftar di sistem.' }
      }
      return { success: false, message: `Gagal membuat akun: ${authError.message}` }
    }

    const userId = authData.user.id
    
    // Explicitly update role in public.users and verify affected row
    const { data: updatedUser, error: updateRoleError } = await supabaseAdmin
      .from('users')
      .update({ role: role })
      .eq('id', userId)
      .select('id, role')
      .single()

    if (updateRoleError || !updatedUser) {
      return { success: false, message: `Gagal menetapkan peran pengguna: ${updateRoleError?.message || 'Tidak ada baris yang diperbarui'}` }
    }

    await logAction('admin', 'Pembuatan Akun Staf', `Membuat akun ${role} baru untuk ${email}`, { target_id: userId, user_id: auth.user.id })

    const delivery = await sendAccountSetupEmail(supabaseAdmin.auth.admin, userId, email.trim())
    return { success: true, message: accountSetupMessage(delivery, email.trim()) }
  } catch (error: any) {
    return { success: false, message: error.message || 'Terjadi kesalahan sistem.' }
  }
}

export async function updateUserRole(userId: string, newRole: string) {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, message: auth.error }

  if (!userId || !newRole) {
    return { success: false, message: 'Data tidak lengkap.' }
  }

  const ALLOWED_STAFF_ROLES = ['admin', 'mentor'] as const
  if (!ALLOWED_STAFF_ROLES.includes(newRole as any)) {
    return { success: false, message: 'Role tidak valid. Hanya admin atau mentor yang diizinkan.' }
  }

  try {
    const supabaseAdmin = createAdminClient()
    
    // Update role in public.users table and verify affected row
    const { data: updatedUser, error: dbError } = await supabaseAdmin
      .from('users')
      .update({ role: newRole })
      .eq('id', userId)
      .select('id, role')
      .single()

    if (dbError || !updatedUser) {
      return { success: false, message: `Gagal memperbarui peran pengguna: ${dbError?.message || 'Tidak ada baris yang diperbarui'}` }
    }

    // Update role in auth user metadata
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      user_metadata: { role: newRole }
    })

    if (authError) throw new Error(`Auth error: ${authError.message}`)

    await logAction('admin', 'Perubahan Peran', `Mengubah peran user ${userId} menjadi ${newRole}`, { target_id: userId, user_id: auth.user.id })

    return { success: true, message: `Role berhasil diubah menjadi ${newRole === 'admin' ? 'Admin' : 'Mentor'}.` }
  } catch (error: any) {
    return { success: false, message: error.message || 'Terjadi kesalahan sistem.' }
  }
}

export async function revokeUserAccess(userId: string) {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, message: auth.error }

  if (!userId) return { success: false, message: 'ID User tidak valid.' }

  try {
    const supabaseAdmin = createAdminClient()
    
    // Ban user in Supabase Auth (ban for a very long time e.g., 87600h = 10 years)
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: '87600h'
    })

    if (authError) throw new Error(`Auth error: ${authError.message}`)

    await logAction('admin', 'Pencabutan Akses', `Mencabut akses (suspend) untuk user ID: ${userId}`, { target_id: userId, user_id: auth.user.id })

    return { success: true, message: 'Akses login pengguna berhasil dicabut.' }
  } catch (error: any) {
    return { success: false, message: error.message || 'Terjadi kesalahan sistem.' }
  }
}

export async function assignBatchesToMentor(mentorId: string, batchIds: string[]) {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, message: auth.error }

  if (typeof mentorId !== 'string' || mentorId.trim() === '') {
    return { success: false, message: 'ID mentor tidak valid.' }
  }

  if (!Array.isArray(batchIds)) {
    return { success: false, message: 'Daftar ID batch tidak valid.' }
  }

  const seenDesiredBatchIds = new Set<string>()
  for (const id of batchIds) {
    if (typeof id !== 'string' || id.trim() === '') {
      return { success: false, message: 'Daftar ID batch berisi elemen yang tidak valid.' }
    }
    if (seenDesiredBatchIds.has(id)) {
      return { success: false, message: 'Daftar ID batch tidak boleh mengandung duplikasi.' }
    }
    seenDesiredBatchIds.add(id)
  }

  const supabaseAdmin = createAdminClient()

  try {
    // Get current batch assignments
    const { data: currentAssignments, error: readError } = await supabaseAdmin
      .from('batch_mentors')
      .select('batch_id')
      .eq('mentor_id', mentorId)

    if (readError) {
      return { success: false, message: readError.message || 'Gagal membaca penugasan batch saat ini.' }
    }

    if (!Array.isArray(currentAssignments)) {
      return { success: false, message: 'Data penugasan mentor tidak valid.' }
    }

    const currentBatchIds: string[] = []
    const seenCurrentBatchIds = new Set<string>()

    for (const row of currentAssignments) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        return { success: false, message: 'Format baris penugasan mentor tidak valid.' }
      }
      const bId = (row as { batch_id?: unknown }).batch_id
      if (typeof bId !== 'string' || bId.trim() === '') {
        return { success: false, message: 'ID batch penugasan mentor pada basis data tidak valid.' }
      }
      if (seenCurrentBatchIds.has(bId)) {
        return { success: false, message: 'Ditemukan duplikasi penugasan batch pada basis data.' }
      }
      seenCurrentBatchIds.add(bId)
      currentBatchIds.push(bId)
    }

    // Batches to remove
    const toRemove = currentBatchIds.filter(id => !batchIds.includes(id))
    // Batches to add
    const toAdd = batchIds.filter(id => !currentBatchIds.includes(id))

    // Remove old assignments
    if (toRemove.length > 0) {
      const { error: deleteError } = await supabaseAdmin
        .from('batch_mentors')
        .delete()
        .eq('mentor_id', mentorId)
        .in('batch_id', toRemove)

      if (deleteError) throw deleteError
    }

    // Add new assignments
    if (toAdd.length > 0) {
      const newAssignments = toAdd.map(batchId => ({
        mentor_id: mentorId,
        batch_id: batchId
      }))

      const { error: insertError } = await supabaseAdmin
        .from('batch_mentors')
        .insert(newAssignments)

      if (insertError) throw insertError
    }

    await logAction('admin', 'Assign Batch ke Mentor', `Mengassign ${batchIds.length} batch kepada mentor ID: ${mentorId}`, { target_id: mentorId, user_id: auth.user.id })

    return { success: true, message: 'Batch assignment berhasil diperbarui.' }
  } catch (error: any) {
    return { success: false, message: error.message || 'Terjadi kesalahan saat assign batch.' }
  }
}

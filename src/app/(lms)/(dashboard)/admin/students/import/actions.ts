'use server'

import { createAdminClient } from '@/utils/supabase/admin'
import { accountSetupMessage, sendAccountSetupEmail } from '@/lib/account-setup-email.server'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import { isEnrollmentTier, type EnrollmentTier } from '@/lib/access-tier'

export type BulkImportResult = {
  success: boolean;
  message: string;
  details?: any;
  jobId?: string;
  jobFinalization?: 'confirmed' | 'unconfirmed';
}

export async function processBulkImport(
  students: { email: string; full_name: string }[],
  batchId: string,
  tier: EnrollmentTier
): Promise<BulkImportResult> {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) {
    return { success: false, message: auth.error }
  }

  if (!isEnrollmentTier(tier)) {
    return { success: false, message: 'Pilih tier enrollment: expert, complete, atau bootcamp.' }
  }
  if (!Array.isArray(students) || students.length === 0) {
    return { success: false, message: 'Tidak ada data siswa yang valid untuk diproses.' }
  }
  if (!batchId || typeof batchId !== 'string' || batchId.trim() === '') {
    return { success: false, message: 'Batch ID tidak valid.' }
  }

  const supabaseAdmin = createAdminClient()

  // Verify batch exists before processing
  let batchCheckResult: any
  try {
    batchCheckResult = await supabaseAdmin
      .from('batches')
      .select('id')
      .eq('id', batchId)
      .single()
  } catch {
    return { success: false, message: 'Batch ID tidak ditemukan di sistem.' }
  }

  if (
    !batchCheckResult ||
    typeof batchCheckResult !== 'object' ||
    Array.isArray(batchCheckResult) ||
    batchCheckResult.error ||
    batchCheckResult.error !== null
  ) {
    return { success: false, message: 'Batch ID tidak ditemukan di sistem.' }
  }

  const batchExists = batchCheckResult.data

  if (
    !batchExists ||
    typeof batchExists !== 'object' ||
    Array.isArray(batchExists) ||
    typeof batchExists.id !== 'string' ||
    !batchExists.id.trim() ||
    batchExists.id !== batchId
  ) {
    return { success: false, message: 'Batch ID tidak ditemukan di sistem.' }
  }

  let successCount = 0
  let existingUserCount = 0
  let emailSent = 0
  let emailFailed = 0
  let failureCount = 0
  const logDetails: any[] = []

  // Create initial bulk import job record using verified admin actor ID
  const verifiedActorId = auth.user.id
  let jobResult: any
  try {
    jobResult = await supabaseAdmin
      .from('bulk_import_jobs')
      .insert({
        batch_id: batchId,
        created_by: verifiedActorId,
        status: 'processing',
        log_details: []
      })
      .select()
      .single()
  } catch (err: any) {
    return {
      success: false,
      message: `Gagal membuat job import: ${err?.message || 'Unknown error'}`
    }
  }

  if (
    !jobResult ||
    typeof jobResult !== 'object' ||
    Array.isArray(jobResult) ||
    jobResult.error ||
    jobResult.error !== null
  ) {
    const reason = jobResult?.error?.message || 'Data job import tidak valid.'
    return {
      success: false,
      message: `Gagal membuat job import: ${reason}`
    }
  }

  const jobData = jobResult.data

  if (
    !jobData ||
    typeof jobData !== 'object' ||
    Array.isArray(jobData) ||
    typeof jobData.id !== 'string' ||
    !jobData.id.trim()
  ) {
    return {
      success: false,
      message: 'Gagal membuat job import: Data job import tidak valid.'
    }
  }

  const jobId: string = jobData.id

  for (let i = 0; i < students.length; i++) {
    const student = students[i]
    const rowEmail =
      student !== null &&
      typeof student === 'object' &&
      !Array.isArray(student) &&
      typeof (student as any).email === 'string' &&
      (student as any).email.trim() !== ''
        ? (student as any).email.trim()
        : `invalid-student-row-${i + 1}@internal.invalid`

    const isStudentPlainRecord =
      student !== null &&
      typeof student === 'object' &&
      !Array.isArray(student) &&
      typeof (student as any).email === 'string' &&
      (student as any).email.trim() !== '' &&
      typeof (student as any).full_name === 'string' &&
      (student as any).full_name.trim() !== ''

    if (!isStudentPlainRecord) {
      failureCount++
      logDetails.push({
        email: rowEmail,
        status: 'error',
        reason: 'Format data siswa tidak valid: email dan full_name non-kosong wajib diisi.'
      })
      continue
    }

    try {
      let userId: string
      let isExisting = false

      // 1. Cek apakah user sudah ada di database
      let userLookupResult: any
      try {
        userLookupResult = await supabaseAdmin
          .from('users')
          .select('id')
          .eq('email', student.email)
          .maybeSingle()
      } catch (err: any) {
        throw new Error(`Gagal membaca data pengguna: ${err?.message || 'Unknown error'}`)
      }

      if (
        !userLookupResult ||
        typeof userLookupResult !== 'object' ||
        Array.isArray(userLookupResult)
      ) {
        throw new Error('Respon database pengguna tidak valid.')
      }

      if (userLookupResult.error) {
        throw new Error(`Gagal membaca data pengguna: ${userLookupResult.error.message || 'Database error'}`)
      }

      if (userLookupResult.error !== null) {
        throw new Error('Respon database pengguna tidak valid: amplop error tidak valid.')
      }

      const existingUser = userLookupResult.data

      if (existingUser === null) {
        // 2. Jika belum ada, Create user di auth.users
        let authResult: any
        try {
          authResult = await supabaseAdmin.auth.admin.createUser({
            email: student.email,
            email_confirm: true,
            user_metadata: {
              full_name: student.full_name,
              role: 'siswa'
            }
          })
        } catch (err: any) {
          throw new Error(`Gagal membuat akun auth: ${err?.message || 'Unknown error'}`)
        }

        if (
          !authResult ||
          typeof authResult !== 'object' ||
          Array.isArray(authResult)
        ) {
          throw new Error('Respon Auth tidak valid.')
        }

        if (authResult.error) {
          throw new Error(authResult.error.message || 'Gagal membuat akun auth.')
        }

        if (authResult.error !== null) {
          throw new Error('Respon Auth tidak valid: amplop error tidak valid.')
        }

        const authData = authResult.data

        if (
          !authData ||
          !authData.user ||
          typeof authData.user !== 'object' ||
          Array.isArray(authData.user) ||
          typeof authData.user.id !== 'string' ||
          !authData.user.id.trim()
        ) {
          throw new Error('Data user auth tidak valid setelah pembuatan akun.')
        }

        userId = authData.user.id
      } else if (
        typeof existingUser === 'object' &&
        !Array.isArray(existingUser) &&
        typeof existingUser.id === 'string' &&
        existingUser.id.trim() !== ''
      ) {
        userId = existingUser.id
        isExisting = true
      } else {
        throw new Error('Respon database pengguna tidak valid.')
      }

      // 3. Cek apakah sudah terdaftar di batch ini
      let enrollLookupResult: any
      try {
        enrollLookupResult = await supabaseAdmin
          .from('enrollments')
          .select('id')
          .eq('user_id', userId)
          .eq('batch_id', batchId)
          .maybeSingle()
      } catch (err: any) {
        throw new Error(`Gagal membaca data enrollment: ${err?.message || 'Unknown error'}`)
      }

      if (
        !enrollLookupResult ||
        typeof enrollLookupResult !== 'object' ||
        Array.isArray(enrollLookupResult)
      ) {
        throw new Error('Respon database enrollment tidak valid.')
      }

      if (enrollLookupResult.error) {
        throw new Error(`Gagal membaca data enrollment: ${enrollLookupResult.error.message || 'Database error'}`)
      }

      if (enrollLookupResult.error !== null) {
        throw new Error('Respon database enrollment tidak valid: amplop error tidak valid.')
      }

      const existingEnroll = enrollLookupResult.data

      if (existingEnroll === null) {
        // 4. Create enrollment
        let enrollInsertResult: any
        try {
          enrollInsertResult = await supabaseAdmin
            .from('enrollments')
            .insert({
              user_id: userId,
              batch_id: batchId,
              status: 'aktif',
              tier,
              enrollment_source: 'bulk_import'
            })
            .select('id, user_id, batch_id, tier, status, enrollment_source')
            .maybeSingle()
        } catch {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (
          !enrollInsertResult ||
          typeof enrollInsertResult !== 'object' ||
          Array.isArray(enrollInsertResult)
        ) {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (enrollInsertResult.error) {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (enrollInsertResult.error !== null) {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        const enrollData = enrollInsertResult.data

        if (
          !enrollData ||
          typeof enrollData !== 'object' ||
          Array.isArray(enrollData)
        ) {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (typeof enrollData.id !== 'string' || enrollData.id.trim() === '') {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (
          enrollData.user_id !== userId ||
          enrollData.batch_id !== batchId ||
          enrollData.tier !== tier ||
          enrollData.status !== 'aktif' ||
          enrollData.enrollment_source !== 'bulk_import'
        ) {
          throw new Error('Gagal enroll: penambahan enrollment belum dapat dikonfirmasi. Data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }
      } else if (
        typeof existingEnroll === 'object' &&
        !Array.isArray(existingEnroll) &&
        typeof existingEnroll.id === 'string' &&
        existingEnroll.id.trim() !== ''
      ) {
        throw new Error('Siswa sudah terdaftar di batch ini.')
      } else {
        throw new Error('Respon database enrollment tidak valid.')
      }

      // 4b. Promosikan role ke 'siswa' secara kondisional hanya jika role masih NULL
      // untuk menghindari menimpa peran admin/mentor jika akun sudah ada sebelumnya
      let roleUpdateResult: any
      try {
        roleUpdateResult = await supabaseAdmin
          .from('users')
          .update({ role: 'siswa' })
          .eq('id', userId)
          .is('role', null)
          .select('id, role')
      } catch {
        throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
      }

      if (
        !roleUpdateResult ||
        typeof roleUpdateResult !== 'object' ||
        Array.isArray(roleUpdateResult)
      ) {
        throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
      }

      if (roleUpdateResult.error) {
        throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
      }

      if (roleUpdateResult.error !== null) {
        throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
      }

      const updatedRoleUsers = roleUpdateResult.data

      if (
        !Array.isArray(updatedRoleUsers) ||
        Object.keys(updatedRoleUsers).length !== updatedRoleUsers.length
      ) {
        throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
      }

      if (updatedRoleUsers.length === 1) {
        const updatedRow = updatedRoleUsers[0]
        if (
          !updatedRow ||
          typeof updatedRow !== 'object' ||
          Array.isArray(updatedRow) ||
          updatedRow.id !== userId ||
          updatedRow.role !== 'siswa'
        ) {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }
      } else if (updatedRoleUsers.length === 0) {
        let profileResult: any
        try {
          profileResult = await supabaseAdmin
            .from('users')
            .select('id, role')
            .eq('id', userId)
            .single()
        } catch {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (
          !profileResult ||
          typeof profileResult !== 'object' ||
          Array.isArray(profileResult)
        ) {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (profileResult.error) {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (profileResult.error !== null) {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        const existingProfile = profileResult.data

        if (
          !existingProfile ||
          typeof existingProfile !== 'object' ||
          Array.isArray(existingProfile) ||
          existingProfile.id !== userId
        ) {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (existingProfile.role === null) {
          throw new Error('Gagal menetapkan peran siswa: peran pengguna tetap tidak terdefinisi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }

        if (
          existingProfile.role !== 'siswa' &&
          existingProfile.role !== 'mentor' &&
          existingProfile.role !== 'admin'
        ) {
          throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
        }
      } else {
        throw new Error('Gagal memperbarui peran siswa: hasil perubahan/profil belum dapat dikonfirmasi. Sebagian data mungkin sudah tersimpan; jangan impor ulang otomatis sebelum pemeriksaan.')
      }

      successCount++
      let msg = 'Akun lama, berhasil dimasukkan ke kelas ini'
      if (isExisting) {
        existingUserCount++
      } else {
        const delivery = await sendAccountSetupEmail(supabaseAdmin.auth.admin, userId, rowEmail)
        if (delivery === 'sent') emailSent++
        else emailFailed++
        msg = accountSetupMessage(delivery, rowEmail)
      }
      logDetails.push({ email: student.email, status: 'success', message: msg })
    } catch (error: any) {
      failureCount++
      logDetails.push({ email: rowEmail, status: 'error', reason: error.message || 'Unknown error' })
    }
  }

  // Update job status
  const desiredFinalStatus =
    failureCount === 0 ? 'completed' : (successCount === 0 ? 'failed' : 'partial_success')

  let finalMessage = `Selesai memproses. ${successCount} berhasil, ${failureCount} gagal.`
  if (emailSent || emailFailed) {
    finalMessage += ` Email untuk membuat kata sandi: ${emailSent} terkirim, ${emailFailed} belum terkirim.`
  }
  if (existingUserCount > 0) {
    finalMessage += ` (Terdapat ${existingUserCount} akun lama yang ditambahkan ke kelas ini).`
  }

  let finalJobReceipt: any
  try {
    finalJobReceipt = await supabaseAdmin
      .from('bulk_import_jobs')
      .update({
        status: desiredFinalStatus,
        log_details: logDetails
      })
      .eq('id', jobId)
      .eq('batch_id', batchId)
      .eq('created_by', verifiedActorId)
      .eq('status', 'processing')
      .select('id, status')
      .maybeSingle()
  } catch {
    finalJobReceipt = null
  }

  const isConfirmed =
    finalJobReceipt !== null &&
    typeof finalJobReceipt === 'object' &&
    !Array.isArray(finalJobReceipt) &&
    'error' in finalJobReceipt &&
    finalJobReceipt.error === null &&
    finalJobReceipt.data !== null &&
    typeof finalJobReceipt.data === 'object' &&
    !Array.isArray(finalJobReceipt.data) &&
    finalJobReceipt.data.id === jobId &&
    finalJobReceipt.data.status === desiredFinalStatus

  if (isConfirmed) {
    return {
      success: successCount > 0,
      message: finalMessage,
      details: logDetails,
      jobId,
      jobFinalization: 'confirmed'
    }
  }

  return {
    success: false,
    message: `${finalMessage} Status akhir job impor belum dapat dikonfirmasi. Sebagian data siswa mungkin sudah tersimpan. Jangan impor ulang otomatis; periksa hasil dan job sebelum mencoba lagi.`,
    details: logDetails,
    jobId,
    jobFinalization: 'unconfirmed'
  }
}

export async function getActiveBatches() {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) {
    return []
  }

  const supabaseAdmin = createAdminClient()
  const { data, error } = await supabaseAdmin
    .from('batches')
    .select('id, name')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Error fetching batches:', error)
    return []
  }
  return data
}

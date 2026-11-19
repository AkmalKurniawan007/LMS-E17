"use server"

import { verifyAdminOrMentorSensitiveRead, isStrictUuid } from "@/lib/sensitive-read-auth.server"

const MAX_REQUESTED_QUIZZES = 200

export interface SanitizedQuizAttempt {
  id: string
  quiz_id: string
  score: number
  is_passed: boolean
  created_at: string
  users: { full_name: string } | null
}

export interface FetchQuizAttemptsResult {
  data: SanitizedQuizAttempt[] | null
  error: string | null
}

/**
 * Mengambil riwayat pengerjaan kuis (quiz_attempts) dengan otorisasi berbasis peran dan batasan batch yang ketat.
 *
 * Jaminan Keamanan:
 * 1. Validasi masukan: quizIds harus berupa array string UUID valid, maksimal 200 item, dinormalisasi dan dideduplikasi.
 * 2. Otorisasi fail-closed: hanya pengguna dengan peran kanonikal 'admin' atau 'mentor' yang diizinkan.
 * 3. Permintaan kosong ([]): mengembalikan { data: null, error: null } HANYA setelah otorisasi sesi berhasil diverifikasi.
 * 4. Pengecekan cakupan batch mentor:
 *    - Setiap kuis harus diverifikasi ada di tabel quizzes dan terhubung ke session_id valid.
 *    - Setiap session_id harus ada di tabel sessions dan terhubung ke batch_id valid.
 *    - Pengguna peran 'mentor' harus terdaftar di batch_mentors untuk SETIAP batch dari seluruh kuis yang diminta.
 *    - Verifikasi penerimaan batch_mentors memvalidasi kardinalitas tepat (tepat satu penugasan per batch target),
 *      identitas mentor yang diverifikasi, batch_id UUID valid yang termasuk batch target, tanpa duplikasi, baris ekstra,
 *      baris malformed, atau baris NULL.
 *    - Permintaan campuran (kuis terdaftar + kuis luar) menolak SELURUH panggilan (tidak ada silent filter).
 * 5. Pengguna peran 'admin' memiliki wewenang pengawasan sistem sehingga dapat membaca kuis tanpa penugasan batch_mentors.
 * 6. Elevated client hanya diinisialisasi setelah verifikasi sesi/peran dan resource sesuai peran; admin tidak memerlukan penugasan mentor.
 * 7. Proyeksi data DTO divalidasi ketat (tanpa koersi / fabrikasi):
 *    - id harus UUID valid.
 *    - quiz_id harus UUID dalam cakupan kuis yang diminta.
 *    - score harus berupa angka berhingga (finite number).
 *    - is_passed harus boolean.
 *    - created_at harus string timestamp valid yang dapat diparsing (finite Date).
 *    - users harus bernilai tepat null atau objek non-array dengan full_name bertipe string.
 *    - Jika ada baris yang tidak memenuhi validasi ini, SELURUH panggilan ditolak (fail-closed, tanpa hasil parsial).
 *    - Seluruh bidang sensitif lain (answers, token, metadata) otomatis dibuang.
 * 8. Sanitasi error aman: tidak membocorkan objek internal PostgrestError atau rincian skema database.
 */
export async function fetchQuizAttemptsByQuizIds(
  quizIds: string[]
): Promise<FetchQuizAttemptsResult> {
  try {
    // 1. Validasi tipe array input
    if (!Array.isArray(quizIds)) {
      return { data: null, error: 'Permintaan tidak valid: ID kuis harus berupa array' }
    }

    // 2. Batasi ukuran maksimum array untuk mencegah DoS
    if (quizIds.length > MAX_REQUESTED_QUIZZES) {
      return { data: null, error: 'Permintaan ditolak: Jumlah kuis melebihi batas maksimum (200)' }
    }

    // 3. Normalisasi (trim + lowercase), validasi format UUID, dan deduplikasi
    const normalizedIds: string[] = []
    const seen = new Set<string>()

    for (const rawId of quizIds) {
      if (typeof rawId !== 'string') {
        return { data: null, error: 'Permintaan tidak valid: ID kuis harus berupa string UUID' }
      }
      const trimmed = rawId.trim().toLowerCase()
      if (!isStrictUuid(trimmed)) {
        return { data: null, error: 'Permintaan tidak valid: Format ID kuis bukan UUID yang sah' }
      }
      if (!seen.has(trimmed)) {
        seen.add(trimmed)
        normalizedIds.push(trimmed)
      }
    }

    const canonicalQuizIds = Object.freeze([...normalizedIds])

    // 4. Verifikasi otentikasi sesi dan peran kanonikal (admin atau mentor)
    const authResult = await verifyAdminOrMentorSensitiveRead()
    if (!authResult.ok) {
      return { data: null, error: 'Akses ditolak: Pengguna tidak memiliki izin untuk melihat riwayat kuis' }
    }

    // 5. Jika array kuis kosong setelah verifikasi otorisasi, kembalikan data null error null (kompatibel kontrak awal)
    if (canonicalQuizIds.length === 0) {
      return { data: null, error: null }
    }

    const sessionClient = authResult.sessionClient

    // 6. Validasi kuis via session client dengan privilege/RLS yang berlaku; konfigurasi produksi belum diverifikasi.
    const { data: quizzesData, error: quizzesError } = await sessionClient
      .from('quizzes')
      .select('id, session_id')
      .in('id', canonicalQuizIds)

    if (quizzesError !== null || quizzesError === undefined || !Array.isArray(quizzesData)) {
      return { data: null, error: 'Gagal memvalidasi data kuis yang diminta' }
    }

    if (quizzesData.length !== canonicalQuizIds.length) {
      return { data: null, error: 'Akses ditolak: Sebagian kuis tidak ditemukan atau tidak tersedia' }
    }

    const foundQuizIds = new Set<string>()
    const sessionIdsSet = new Set<string>()

    for (const q of quizzesData) {
      if (!q || typeof q !== 'object' || Array.isArray(q)) {
        return { data: null, error: 'Gagal memproses data kuis' }
      }
      const qId = typeof q.id === 'string' ? q.id.toLowerCase() : ''
      if (!canonicalQuizIds.includes(qId) || foundQuizIds.has(qId)) {
        return { data: null, error: 'Anomali data kuis terdeteksi' }
      }
      foundQuizIds.add(qId)

      const sId = typeof q.session_id === 'string' ? q.session_id.trim().toLowerCase() : ''
      if (!isStrictUuid(sId)) {
        return { data: null, error: 'Kuis tidak memiliki sesi pembelajaran yang valid' }
      }
      sessionIdsSet.add(sId)
    }

    if (foundQuizIds.size !== canonicalQuizIds.length) {
      return { data: null, error: 'Akses ditolak: Jumlah kuis valid tidak cocok dengan permintaan' }
    }

    // 7. Jika peran adalah mentor, validasi rantai relasi sesi -> batch -> batch_mentors
    // Pengguna peran admin dilewati dari rantai penugasan batch_mentors karena memiliki wewenang independen
    if (authResult.role === 'mentor') {
      const uniqueSessionIds = Object.freeze([...sessionIdsSet])

      // Kueri 2: Ambil batch_id dari tabel sessions
      const { data: sessionsData, error: sessionsError } = await sessionClient
        .from('sessions')
        .select('id, batch_id')
        .in('id', uniqueSessionIds)

      if (sessionsError !== null || sessionsError === undefined || !Array.isArray(sessionsData)) {
        return { data: null, error: 'Gagal memvalidasi sesi kuis' }
      }

      if (sessionsData.length !== uniqueSessionIds.length) {
        return { data: null, error: 'Akses ditolak: Sebagian sesi kuis tidak ditemukan' }
      }

      const foundSessionIds = new Set<string>()
      const batchIdsSet = new Set<string>()

      for (const s of sessionsData) {
        if (!s || typeof s !== 'object' || Array.isArray(s)) {
          return { data: null, error: 'Gagal memproses data sesi kuis' }
        }
        const sId = typeof s.id === 'string' ? s.id.toLowerCase() : ''
        if (!uniqueSessionIds.includes(sId) || foundSessionIds.has(sId)) {
          return { data: null, error: 'Anomali data sesi kuis terdeteksi' }
        }
        foundSessionIds.add(sId)

        const bId = typeof s.batch_id === 'string' ? s.batch_id.trim().toLowerCase() : ''
        if (!isStrictUuid(bId)) {
          return { data: null, error: 'Sesi kuis tidak terhubung ke batch yang valid' }
        }
        batchIdsSet.add(bId)
      }

      if (foundSessionIds.size !== uniqueSessionIds.length) {
        return { data: null, error: 'Akses ditolak: Jumlah sesi valid tidak cocok' }
      }

      const targetBatchIds = Object.freeze([...batchIdsSet])
      const targetBatchSet = new Set(targetBatchIds)

      // Kueri 3: Verifikasi penugasan mentor di tabel batch_mentors
      const { data: mentorBatchesData, error: mentorBatchesError } = await sessionClient
        .from('batch_mentors')
        .select('mentor_id, batch_id')
        .eq('mentor_id', authResult.userId)
        .in('batch_id', targetBatchIds)

      if (mentorBatchesError !== null || mentorBatchesError === undefined || !Array.isArray(mentorBatchesData)) {
        return { data: null, error: 'Gagal memvalidasi penugasan mentor' }
      }

      // Validasi tanda terima penugasan secara ketat (kardinalitas tepat, tepat 1 per target, UUID sah, tanpa duplikat/ekstra)
      if (mentorBatchesData.length !== targetBatchIds.length) {
        return { data: null, error: 'Akses ditolak: Penugasan batch mentor tidak lengkap atau tidak valid' }
      }

      const mentorAssignedBatches = new Set<string>()
      for (const mb of mentorBatchesData) {
        if (!mb || typeof mb !== 'object' || Array.isArray(mb)) {
          return { data: null, error: 'Data penugasan mentor tidak valid' }
        }
        if (mb.mentor_id !== authResult.userId) {
          return { data: null, error: 'Anomali identitas penugasan mentor terdeteksi' }
        }
        if (typeof mb.batch_id !== 'string' || !isStrictUuid(mb.batch_id)) {
          return { data: null, error: 'Data penugasan batch tidak valid' }
        }
        const normalizedBatchId = mb.batch_id.toLowerCase()
        if (!targetBatchSet.has(normalizedBatchId)) {
          return { data: null, error: 'Penugasan batch di luar cakupan terdeteksi' }
        }
        if (mentorAssignedBatches.has(normalizedBatchId)) {
          return { data: null, error: 'Duplikasi penugasan batch terdeteksi' }
        }
        mentorAssignedBatches.add(normalizedBatchId)
      }

      if (mentorAssignedBatches.size !== targetBatchIds.length) {
        return { data: null, error: 'Akses ditolak: Anda tidak memiliki akses ke satu atau lebih kuis yang diminta' }
      }
    }

    // 8. Pemeriksaan sesuai peran selesai; ini bukan transaksi atomik dengan pembacaan elevated berikutnya.
    const { createAdminClient } = await import('@/utils/supabase/admin')
    const adminClient = createAdminClient()

    const { data: rawAttempts, error: attemptsError } = await adminClient
      .from('quiz_attempts')
      .select(`
        id,
        quiz_id,
        score,
        is_passed,
        created_at,
        users ( full_name )
      `)
      .in('quiz_id', canonicalQuizIds)
      .order('created_at', { ascending: false })

    if (attemptsError !== null || attemptsError === undefined || !Array.isArray(rawAttempts)) {
      return { data: null, error: 'Gagal mengambil riwayat pengerjaan kuis' }
    }

    // 9. Validasi ketat tanda terima pengerjaan kuis (tanpa koersi / fabrikasi nilai)
    const canonicalSet = new Set(canonicalQuizIds)
    const sanitizedAttempts: SanitizedQuizAttempt[] = []

    for (const item of rawAttempts) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: baris data tidak valid' }
      }

      // Validasi ID riwayat kuis (harus UUID sah)
      if (typeof item.id !== 'string' || !isStrictUuid(item.id)) {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: ID riwayat kuis tidak valid' }
      }
      const attemptId = item.id.toLowerCase()

      // Validasi quiz_id (harus UUID dan berada dalam subset kuis yang diotorisasi)
      if (typeof item.quiz_id !== 'string') {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: ID kuis tidak valid' }
      }
      const qId = item.quiz_id.toLowerCase()
      if (!canonicalSet.has(qId)) {
        return { data: null, error: 'Integritas data kuis terlanggar: kuis di luar cakupan ditemukan' }
      }

      // Validasi score (harus tipe number berhingga, bukan string/NaN/Infinity/null/undefined)
      if (typeof item.score !== 'number' || !Number.isFinite(item.score) || Number.isNaN(item.score)) {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: format nilai tidak valid' }
      }
      const score = item.score

      // Validasi is_passed (harus tipe boolean eksak)
      if (typeof item.is_passed !== 'boolean') {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: format status kelulusan tidak valid' }
      }
      const isPassed = item.is_passed

      // Validasi created_at (harus string tanggal yang valid dan dapat diparsing)
      if (typeof item.created_at !== 'string' || item.created_at.trim().length === 0) {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: tanggal pengerjaan tidak valid' }
      }
      const parsedTimestamp = Date.parse(item.created_at)
      if (!Number.isFinite(parsedTimestamp)) {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: format tanggal pengerjaan tidak sah' }
      }
      const createdAt = item.created_at

      // Validasi relasi users (harus tepat null atau objek non-array dengan full_name bertipe string)
      let safeUser: { full_name: string } | null = null
      if (item.users === null) {
        safeUser = null
      } else if (typeof item.users === 'object' && !Array.isArray(item.users)) {
        if (typeof (item.users as any).full_name !== 'string') {
          return { data: null, error: 'Gagal memproses data pengerjaan kuis: nama pengguna tidak valid' }
        }
        safeUser = { full_name: (item.users as any).full_name }
      } else {
        return { data: null, error: 'Gagal memproses data pengerjaan kuis: profil pengguna tidak valid' }
      }

      sanitizedAttempts.push({
        id: attemptId,
        quiz_id: qId,
        score,
        is_passed: isPassed,
        created_at: createdAt,
        users: safeUser,
      })
    }

    return { data: sanitizedAttempts, error: null }
  } catch {
    return { data: null, error: 'Terjadi kesalahan internal saat memuat riwayat kuis' }
  }
}

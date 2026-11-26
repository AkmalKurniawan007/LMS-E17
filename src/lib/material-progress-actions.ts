'use server'

import { createClient } from '@/utils/supabase/server'
import { requireCapability } from './access-tier.server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type MaterialProgressResult = { completed: boolean; error: string | null }

const NOT_ALLOWED = 'Progres materi tidak dapat disimpan untuk akun ini.'

/**
 * Pastikan materi milik sesi itu, sesi milik batch tempat user terdaftar aktif,
 * dan tier enrollment-nya punya akses kelas. Identitas hanya dari sesi login.
 */
async function verifyOwnedMaterial(sessionId: unknown, materialId: unknown) {
  if (typeof sessionId !== 'string' || typeof materialId !== 'string' || !UUID.test(sessionId) || !UUID.test(materialId)) return null
  const client = await createClient()
  const auth = await client.auth.getUser()
  const userId = auth?.data?.user?.id
  if (auth?.error || typeof userId !== 'string') return null

  const session = await client.from('sessions').select('id, batch_id').eq('id', sessionId).maybeSingle()
  if (session.error || session.data?.id !== sessionId || typeof session.data.batch_id !== 'string') return null
  try {
    // Enrollment aktif pada batch ini + tier yang punya akses kelas (sama dengan getOwnedClassMaterial).
    await requireCapability(userId, session.data.batch_id, 'live_session')
  } catch {
    return null
  }
  const material = await client.from('materials').select('id, session_id').eq('id', materialId).eq('session_id', sessionId).maybeSingle()
  if (material.error || material.data?.id !== materialId || material.data.session_id !== sessionId) return null
  return { client, userId, materialId }
}

/** Status selesai materi untuk siswa yang sedang login (dipakai saat halaman dimuat ulang). */
export async function getMaterialCompletion(sessionId: string, materialId: string): Promise<MaterialProgressResult> {
  const owned = await verifyOwnedMaterial(sessionId, materialId)
  if (!owned) return { completed: false, error: NOT_ALLOWED }
  const { data, error } = await owned.client
    .from('material_progress')
    .select('is_completed')
    .eq('user_id', owned.userId)
    .eq('material_id', owned.materialId)
    .maybeSingle()
  if (error) return { completed: false, error: 'Progres materi belum dapat dibaca.' }
  return { completed: data?.is_completed === true, error: null }
}

/** Tandai materi selesai: upsert satu baris per (user_id, material_id). */
export async function markMaterialComplete(sessionId: string, materialId: string): Promise<MaterialProgressResult> {
  const owned = await verifyOwnedMaterial(sessionId, materialId)
  if (!owned) return { completed: false, error: NOT_ALLOWED }

  const existing = await owned.client
    .from('material_progress')
    .select('is_completed')
    .eq('user_id', owned.userId)
    .eq('material_id', owned.materialId)
    .maybeSingle()
  if (existing.error) return { completed: false, error: 'Progres materi belum dapat dibaca.' }
  // Sudah selesai: jangan timpa waktu selesai yang pertama.
  if (existing.data?.is_completed === true) return { completed: true, error: null }

  const { error } = await owned.client
    .from('material_progress')
    .upsert(
      { user_id: owned.userId, material_id: owned.materialId, is_completed: true, completed_at: new Date().toISOString() },
      { onConflict: 'user_id,material_id' },
    )
  if (error) return { completed: false, error: 'Progres materi gagal disimpan. Coba lagi.' }
  return { completed: true, error: null }
}

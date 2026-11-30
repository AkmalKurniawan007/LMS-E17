import 'server-only'

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'
import { createPublicClient } from '@/utils/supabase/public'
import type { MarketingProgram } from '@/app/(lms)/(dashboard)/admin/marketing/program-actions'

/** Tag cache untuk katalog program marketing publik. */
export const MARKETING_CATALOG_TAG = 'marketing-catalog'

// Explicit safe projection: omit private video_url completely from public read
const PUBLIC_PROGRAM_PROJECTION = `
        id, slug, name, short_name, description, sessions_count, modules_count, rating, students_count, thumbnail_text, is_active, is_flagship, sort_order, updated_at, lms_program_id,
        tiers: marketing_program_tiers(*),
        curriculum: marketing_program_curriculum(id, program_id, title, description, duration, preview_video_url, sort_order, access_tiers, program_session_id)
      `

async function readActiveMarketingPrograms(): Promise<MarketingProgram[]> {
  const supabase = createPublicClient()
  const { data, error } = await supabase
    .from('marketing_programs')
    .select(PUBLIC_PROGRAM_PROJECTION)
    .eq('is_active', true)
    .order('sort_order', { ascending: true })

  // Error dilempar (bukan dikembalikan kosong) supaya hasil gagal tidak ikut tersimpan di cache.
  if (error) throw error

  return (data || []).map((p: any) => ({
    ...p,
    // Paket yang dinonaktifkan admin tidak boleh tampil di halaman publik.
    tiers: (p.tiers || []).filter((t: any) => t.is_active !== false).sort((a: any, b: any) => a.sort_order - b.sort_order),
    curriculum: (p.curriculum || []).sort((a: any, b: any) => a.sort_order - b.sort_order),
  })) as MarketingProgram[]
}

/**
 * Katalog program aktif, di-cache lintas request (sama untuk semua pengunjung).
 * Dibuang otomatis saat admin mengubah program/paket/kurikulum (lihat revalidateMarketingCatalog),
 * dan paling lama 5 menit untuk perubahan yang dilakukan langsung di database.
 */
export const getCachedActiveMarketingPrograms = unstable_cache(
  readActiveMarketingPrograms,
  ['marketing-catalog', 'active-programs-v1'],
  { tags: [MARKETING_CATALOG_TAG], revalidate: 300 }
)

/** Panggil setelah data katalog berubah: buang cache katalog dan semua halaman marketing (ID & EN). */
export function revalidateMarketingCatalog() {
  revalidateTag(MARKETING_CATALOG_TAG, { expire: 0 })
  revalidatePath('/[locale]', 'layout')
}

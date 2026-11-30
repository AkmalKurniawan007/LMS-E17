import { createClient } from '@supabase/supabase-js'

/**
 * Klien Supabase anon TANPA cookie.
 * Hanya untuk data katalog publik yang sama untuk semua pengunjung, sehingga hasilnya
 * aman disimpan di cache lintas request. Jangan dipakai untuk data milik pengguna.
 */
export function createPublicClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  )
}

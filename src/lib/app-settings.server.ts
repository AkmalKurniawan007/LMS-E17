import 'server-only'

import { revalidateTag, unstable_cache } from 'next/cache'
import { createAdminClient } from '@/utils/supabase/admin'
import { APP_SETTINGS_DEFAULTS, parseAppSettings, type AppSettings } from './app-settings'

export { APP_SETTINGS_DEFAULTS, parseAppSettings, type AppSettings }
export const APP_SETTINGS_TAG = 'app-settings'

const readCached = unstable_cache(async () => {
  const { data, error } = await createAdminClient().from('global_settings').select('data').eq('id', 1).maybeSingle()
  // Dilempar agar kegagalan baca tidak ikut tersimpan di cache.
  if (error) throw error
  return parseAppSettings(data?.data)
}, ['app-settings-v1'], { revalidate: 60, tags: [APP_SETTINGS_TAG] })

/** Dibaca server (komponen server, action, route). Gagal baca → bawaan aman. */
export async function getAppSettings(): Promise<AppSettings> {
  try {
    return await readCached()
  } catch {
    return APP_SETTINGS_DEFAULTS
  }
}

/** Dipanggil setelah Admin menyimpan Pengaturan. */
export function invalidateAppSettings() {
  revalidateTag(APP_SETTINGS_TAG, { expire: 0 })
}

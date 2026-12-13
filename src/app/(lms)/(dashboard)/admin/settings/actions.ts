'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { isValidMapsUrl } from '@/lib/session-location'

import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import { APP_SETTINGS_DEFAULTS, invalidateAppSettings, parseAppSettings, type AppSettings } from '@/lib/app-settings.server'

export type SystemSettings = AppSettings & {
  minAttendance: number
  passingGrade: number
  weightAttendance: number
  weightTaskAndQuiz: number
  weightProject: number
  officeName: string
  officeAddress: string
  officeMapsUrl: string
}

const defaultSettings: SystemSettings = {
  ...APP_SETTINGS_DEFAULTS,
  minAttendance: 80,
  passingGrade: 70,
  weightAttendance: 10,
  weightTaskAndQuiz: 40,
  weightProject: 50,
  officeName: '',
  officeAddress: '',
  officeMapsUrl: ''
}

async function readSettings(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await supabase.from('global_settings').select('data, updated_at').eq('id', 1).single()
  if (error || !data?.data || typeof data.data !== 'object' || Array.isArray(data.data) ||
      (data.updated_at !== null && typeof data.updated_at !== 'string')) return null
  return data
}

export async function getSettings(): Promise<{ settings: SystemSettings; version: string | null } | null> {
  try {
    const supabase = await createClient()
    if (!(await verifyMarketingAdmin(supabase)).ok) return null
    const row = await readSettings(supabase)
    if (!row) return null
    const fields = Object.keys(defaultSettings).map(key => [key, row.data[key] ?? defaultSettings[key as keyof SystemSettings]])
    const settings = { ...defaultSettings, ...Object.fromEntries(fields), ...parseAppSettings(row.data) }
    return { settings, version: row.updated_at }
  } catch {
    return null
  }
}

export async function updateSettings(data: SystemSettings, version: string | null) {
  try {
    const supabase = await createClient()
    const admin = await verifyMarketingAdmin(supabase)
    if (!admin.ok) return { success: false, error: admin.error }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { success: false, error: 'Pengaturan tidak valid.' }

    // Hanya terima kolom formulir; kunci lain tetap berasal dari database.
    const patch: Record<string, unknown> = {}
    const parsed = parseAppSettings(data)
    for (const key of Object.keys(defaultSettings) as (keyof SystemSettings)[]) {
      if (!Object.hasOwn(data, key)) continue
      const raw = data[key]
      let value = typeof raw === 'string' ? raw.trim() : raw
      if (key === 'accentColor' && typeof value === 'string') value = value.toLowerCase()
      const valid = Object.hasOwn(parsed, key) ? parsed[key as keyof AppSettings] === value
        : key.startsWith('office') ? typeof value === 'string' && value.length <= (key === 'officeName' ? 200 : 2048)
        : typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
      if (!valid || (key === 'logoUrl' && value && !URL.canParse(String(value)))) {
        return { success: false, error: `Nilai ${key} tidak valid.` }
      }
      patch[key] = value
    }
    if (patch.officeMapsUrl && !isValidMapsUrl(String(patch.officeMapsUrl))) return { success: false, error: 'Link Google Maps kantor tidak valid.' }
    const existing = await readSettings(supabase)
    if (!existing) return { success: false, error: 'Pengaturan lama tidak dapat dibaca. Muat ulang halaman.' }
    const conflict = { success: false, error: 'Pengaturan telah berubah. Muat ulang halaman sebelum menyimpan kembali.' }
    if (existing.updated_at !== version) return conflict
    const merged = { ...existing.data, ...patch }
    for (const key of ['smtpHost', 'smtpPort', 'smtpUser', 'smtpPassword', 'sessionTimeoutMinutes', 'gracePeriodHours', 'primaryColor', 'maxActiveDevices']) delete merged[key]
    const weights = { ...defaultSettings, ...merged }
    if (weights.weightAttendance + weights.weightTaskAndQuiz + weights.weightProject !== 100) {
      return { success: false, error: 'Total bobot harus 100%.' }
    }
    const updated_at = new Date(Math.max(Date.now(), version ? Date.parse(version) + 1 : 0)).toISOString()
    const update = supabase.from('global_settings').update({ data: merged, updated_at }).eq('id', 1)
    const conditional = version === null ? update.is('updated_at', null) : update.eq('updated_at', version)
    const { data: saved, error } = await conditional.select('id, updated_at').maybeSingle()

    if (error) {
      console.error('Supabase error updating settings:', error)
      return { success: false, error: 'Pengaturan gagal disimpan.' }
    }
    
    if (saved?.id !== 1 || typeof saved.updated_at !== 'string') return conflict
    invalidateAppSettings()
    revalidatePath('/admin/settings')
    return { success: true, version: saved.updated_at as string }
  } catch (error) {
    console.error('Failed to update settings:', error)
    return { success: false, error: 'Failed to update settings' }
  }
}

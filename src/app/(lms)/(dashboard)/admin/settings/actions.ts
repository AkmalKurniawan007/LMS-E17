'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/utils/supabase/server'
import { isValidMapsUrl } from '@/lib/session-location'

export type SystemSettings = {
  institutionName: string
  contactEmail: string
  minAttendance: number
  timezone: string
  passingGrade: number
  gracePeriodHours: number
  maintenanceMode: boolean
  sessionTimeoutMinutes: number
  maxActiveDevices: number
  primaryColor: string
  logoUrl: string
  weightAttendance: number
  weightTaskAndQuiz: number
  weightProject: number
  maxQuizRetries: number
  defaultCertificateUrl: string
  requirePortfolioValidation: boolean
  officeName?: string
  officeAddress?: string
  officeMapsUrl?: string
}

const defaultSettings: SystemSettings = {
  institutionName: 'E17 Course',
  contactEmail: 'info@e17course.com',
  minAttendance: 80,
  timezone: 'Asia/Jakarta',
  passingGrade: 70,
  gracePeriodHours: 24,
  maintenanceMode: false,
  sessionTimeoutMinutes: 60,
  maxActiveDevices: 2,
  primaryColor: '#1e3a8a',
  logoUrl: '',
  weightAttendance: 10,
  weightTaskAndQuiz: 40,
  weightProject: 50,
  maxQuizRetries: 3,
  defaultCertificateUrl: '',
  requirePortfolioValidation: true,
  officeName: '',
  officeAddress: '',
  officeMapsUrl: ''
}

export async function getSettings(): Promise<SystemSettings> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('global_settings')
      .select('data')
      .eq('id', 1)
      .single()

    if (error || !data) {
      console.warn('Could not fetch settings from DB, using defaults. Error:', error?.message)
      return defaultSettings
    }
    
    // Merge DB data with defaults to ensure all fields exist
    return { ...defaultSettings, ...(data.data as Partial<SystemSettings>) }
  } catch (error) {
    console.error('Failed to get settings:', error)
    return defaultSettings
  }
}

export async function updateSettings(data: SystemSettings) {
  try {
    const officeMapsUrl = (data.officeMapsUrl ?? '').trim()
    if (officeMapsUrl && !isValidMapsUrl(officeMapsUrl)) return { success: false, error: 'Link Google Maps kantor tidak valid.' }
    const supabase = await createClient()
    // Merge into the stored object so keys this form does not know about are kept.
    const { data: existing } = await supabase.from('global_settings').select('data').eq('id', 1).maybeSingle()
    // Secrets must never live in this table (readable by every signed-in user); drop legacy SMTP keys.
    const { smtpHost, smtpPort, smtpUser, smtpPassword, ...merged } = { ...(existing?.data as Record<string, unknown> | null), ...data, officeMapsUrl } as Record<string, unknown>
    const { error } = await supabase
      .from('global_settings')
      .upsert({ id: 1, data: merged, updated_at: new Date().toISOString() })

    if (error) {
      console.error('Supabase error updating settings:', error)
      return { success: false, error: error.message }
    }
    
    revalidatePath('/admin/settings')
    return { success: true }
  } catch (error) {
    console.error('Failed to update settings:', error)
    return { success: false, error: 'Failed to update settings' }
  }
}

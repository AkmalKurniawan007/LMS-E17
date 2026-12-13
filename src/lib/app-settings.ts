/**
 * Pengaturan Admin yang dipakai aplikasi. Hanya kunci non-rahasia yang dibaca.
 * Kunci lama (sessionTimeoutMinutes=60, gracePeriodHours=24, primaryColor) tidak pernah berlaku;
 * kunci baru dipakai agar mengaktifkannya tidak diam-diam mengubah perilaku yang berjalan.
 */
export type AppSettings = {
  institutionName: string
  contactEmail: string
  timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura'
  lateGraceHours: number
  maintenanceMode: boolean
  idleTimeoutMinutes: number
  maxQuizRetries: number
  accentColor: string
  logoUrl: string
}

export const APP_SETTINGS_DEFAULTS: AppSettings = {
  institutionName: 'E17 Course',
  contactEmail: 'info@e17course.com',
  timezone: 'Asia/Jakarta',
  lateGraceHours: 0,
  maintenanceMode: false,
  idleTimeoutMinutes: 720,
  maxQuizRetries: 3,
  accentColor: '',
  logoUrl: '',
}

const int = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback
const text = (value: unknown, max: number, fallback: string) =>
  typeof value === 'string' && value.trim() && value.trim().length <= max ? value.trim() : fallback

/** Validasi ketat: nilai rusak/kosong selalu kembali ke bawaan aman. */
export function parseAppSettings(raw: unknown): AppSettings {
  const d = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
  const zone = d.timezone === 'Asia/Makassar' || d.timezone === 'Asia/Jayapura' ? d.timezone : 'Asia/Jakarta'
  const color = typeof d.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(d.accentColor) ? d.accentColor.toLowerCase() : ''
  const logo = typeof d.logoUrl === 'string' && /^https:\/\/[^\s"'<>]{1,2040}$/.test(d.logoUrl.trim()) ? d.logoUrl.trim() : ''
  return {
    institutionName: text(d.institutionName, 100, APP_SETTINGS_DEFAULTS.institutionName),
    contactEmail: typeof d.contactEmail === 'string' && /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[^\s@<>"]{2,}$/.test(d.contactEmail.trim())
      ? d.contactEmail.trim() : APP_SETTINGS_DEFAULTS.contactEmail,
    timezone: zone,
    lateGraceHours: int(d.lateGraceHours, 0, 168, APP_SETTINGS_DEFAULTS.lateGraceHours),
    maintenanceMode: d.maintenanceMode === true,
    idleTimeoutMinutes: int(d.idleTimeoutMinutes, 15, 10080, APP_SETTINGS_DEFAULTS.idleTimeoutMinutes),
    maxQuizRetries: int(d.maxQuizRetries, 1, 20, APP_SETTINGS_DEFAULTS.maxQuizRetries),
    accentColor: color,
    logoUrl: logo,
  }
}

export function lmsAccentStyle(color: string) {
  if (!color) return undefined
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const blackContrast = (luminance + 0.05) / 0.05
  const whiteContrast = 1.05 / (luminance + 0.05)
  return { '--color-e17-primary': color, '--lms-on-accent': blackContrast >= whiteContrast ? '#000' : '#fff' }
}

"use client"

import * as React from "react"
import { Settings as SettingsIcon, Bell, Shield, Palette, Save, Loader2, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { isValidMapsUrl } from "@/lib/session-location"
import { getSettings, updateSettings, SystemSettings } from "./actions"

type Tab = 'umum' | 'keamanan' | 'notifikasi' | 'tema'

export default function AdminSettingsPage() {
  const [isLoading, setIsLoading] = React.useState(true)
  const [isSaving, setIsSaving] = React.useState(false)
  const [version, setVersion] = React.useState<string | null>()
  const [activeTab, setActiveTab] = React.useState<Tab>('umum')
  
  const [settings, setSettings] = React.useState<SystemSettings>({
    institutionName: '',
    contactEmail: '',
    minAttendance: 80,
    timezone: 'Asia/Jakarta',
    passingGrade: 70,
    lateGraceHours: 0,
    maintenanceMode: false,
    idleTimeoutMinutes: 720,
    accentColor: '',
    logoUrl: '',
    weightAttendance: 10,
    weightTaskAndQuiz: 40,
    weightProject: 50,
    maxQuizRetries: 3,
    officeName: '',
    officeAddress: '',
    officeMapsUrl: ''
  })

  React.useEffect(() => {
    async function loadSettings() {
      const data = await getSettings().catch(() => null)
      if (!active) return
      if (data) {
        setSettings(data.settings)
        setVersion(data.version)
      }
      setIsLoading(false)
    }
    let active = true
    loadSettings()
    return () => { active = false }
  }, [])

  const handleSave = async () => {
    if (version === undefined || isSaving) return
    const mapsUrl = (settings.officeMapsUrl ?? '').trim()
    if (mapsUrl && !isValidMapsUrl(mapsUrl)) { alert("Link Google Maps kantor tidak valid (harus https dari Google Maps)."); return }
    setIsSaving(true)
    const sanitized = {
      ...settings,
      lateGraceHours: Number(settings.lateGraceHours),
      minAttendance: Number(settings.minAttendance) || 0,
      passingGrade: Number(settings.passingGrade) || 0,
      maxQuizRetries: Number(settings.maxQuizRetries) || 0,
      weightAttendance: Number(settings.weightAttendance) || 0,
      weightTaskAndQuiz: Number(settings.weightTaskAndQuiz) || 0,
      weightProject: Number(settings.weightProject) || 0,
      idleTimeoutMinutes: Number(settings.idleTimeoutMinutes),
    }
    const result = await updateSettings(sanitized, version).catch(() => null)
    setIsSaving(false)
    if (result?.success && result.version) {
      setVersion(result.version)
      const { logAction } = await import('@/utils/logger-actions')
      await logAction('admin', 'Ubah Pengaturan Global', `Mengubah Nama Institusi menjadi ${settings.institutionName}`)
      alert("Pengaturan berhasil disimpan!")
    } else {
      alert(result?.error || "Gagal menyimpan pengaturan.")
    }
  }

  const handleTabChange = (tab: Tab) => {
    setActiveTab(tab)
  }

  const TabButton = ({ id, icon: Icon, label }: { id: Tab, icon: any, label: string }) => (
    <button 
      onClick={() => handleTabChange(id)}
      className={`flex w-full items-center px-3 py-2 rounded-md font-medium text-sm transition-colors ${
        activeTab === id 
          ? 'bg-slate-100 text-e17-navy border border-slate-200' 
          : 'text-slate-600 hover:bg-slate-50 border border-transparent'
      }`}
    >
      <Icon className="mr-3 h-4 w-4" /> {label}
    </button>
  )

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Pengaturan Sistem</h1>
          <p className="text-sm text-slate-500 mt-1">Konfigurasi global platform E17 Course.</p>
        </div>
        <div className="mt-4 md:mt-0 flex gap-3">
          <Button 
            variant="orange" 
            className="font-bold shadow-sm" 
            onClick={handleSave} 
            disabled={isSaving || isLoading || version === undefined || ((settings.weightAttendance || 0) + (settings.weightTaskAndQuiz || 0) + (settings.weightProject || 0) !== 100)}
          >
            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />} 
            {isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
        {/* Sidebar Nav */}
        <div className="md:col-span-1">
          <nav className="flex flex-col space-y-1 bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
            <TabButton id="umum" icon={SettingsIcon} label="Umum & Akademik" />
            <TabButton id="keamanan" icon={Shield} label="Keamanan" />
            <TabButton id="notifikasi" icon={Bell} label="Notifikasi Email" />
            <TabButton id="tema" icon={Palette} label="Kustomisasi (Tema)" />
          </nav>
        </div>

        {/* Content */}
        <div className="md:col-span-3 space-y-6">
          <div className="card-clean p-6">
            {isLoading ? (
              <div className="py-12 flex justify-center items-center text-slate-400">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>
            ) : version === undefined ? (
              <p role="alert" className="text-sm text-red-700">Pengaturan gagal dimuat. Muat ulang halaman untuk mencoba lagi.</p>
            ) : (
              <div className="space-y-6">
                
                {/* UMUM & AKADEMIK TAB */}
                {activeTab === 'umum' && (
                  <div className="space-y-5 animate-in fade-in duration-300">
                    <h2 className="text-lg font-bold text-e17-dark mb-4 border-b border-slate-100 pb-2">Informasi Umum & Akademik</h2>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Nama Institusi</label>
                        <input 
                          type="text" 
                          value={settings.institutionName}
                          onChange={(e) => setSettings({...settings, institutionName: e.target.value})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" 
                        />
                        <p className="text-xs text-slate-500 mt-1">Nama pengirim email sistem dan institusi di bagian bawah LMS.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Email Kontak Utama</label>
                        <input 
                          type="email" 
                          value={settings.contactEmail}
                          onChange={(e) => setSettings({...settings, contactEmail: e.target.value})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" 
                        />
                        <p className="text-xs text-slate-500 mt-1">Kontak di bagian bawah email dan LMS, bukan alamat pengirim.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Nama Kantor</label>
                        <input type="text" value={settings.officeName ?? ''} onChange={(e) => setSettings({...settings, officeName: e.target.value})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" />
                        <p className="text-xs text-slate-500 mt-1">Nama lokasi untuk sesi tatap muka di kantor.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Alamat Kantor</label>
                        <input type="text" value={settings.officeAddress ?? ''} onChange={(e) => setSettings({...settings, officeAddress: e.target.value})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" />
                        <p className="text-xs text-slate-500 mt-1">Alamat yang dilihat peserta sesi di kantor.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Link Google Maps Kantor</label>
                        <input type="url" value={settings.officeMapsUrl ?? ''} onChange={(e) => setSettings({...settings, officeMapsUrl: e.target.value})} placeholder="https://maps.app.goo.gl/..."
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" />
                        <p className="text-xs text-slate-500 mt-1">Petunjuk arah ke kantor untuk peserta.</p>
                        {settings.officeMapsUrl && !isValidMapsUrl(settings.officeMapsUrl.trim()) && <p className="text-xs text-red-600 mt-1">Link harus https dari Google Maps.</p>}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Zona Waktu Default</label>
                        <select 
                          value={settings.timezone}
                          onChange={(e) => setSettings({...settings, timezone: e.target.value as SystemSettings['timezone']})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy"
                        >
                          <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
                          <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
                          <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
                        </select>
                        <p className="text-xs text-slate-500 mt-1">Pilihan awal saat membuat batch baru.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Toleransi Keterlambatan Tugas</label>
                        <div className="relative">
                          <input 
                            type="number" 
                            placeholder="0"
                            min={0} max={168} aria-label="Toleransi keterlambatan dalam jam"
                            value={settings.lateGraceHours}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setSettings({...settings, lateGraceHours: Number(e.target.value)})}
                            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy pr-12" 
                          />
                          <span className="absolute right-3 top-2.5 text-sm text-slate-500">Jam</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">Tambahan 0–168 jam setelah tenggat. Tugas tetap ditandai terlambat.</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Syarat Minimal Kehadiran (%)</label>
                        <input 
                          type="number" 
                          placeholder="0"
                          value={settings.minAttendance ?? ''}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setSettings({...settings, minAttendance: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0)})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" 
                        />
                        <p className="text-xs text-slate-500 mt-1">Persentase kehadiran minimum untuk lulus.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">KKM / Nilai Kelulusan Minimal</label>
                        <input 
                          type="number" 
                          placeholder="0"
                          value={settings.passingGrade ?? ''}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => setSettings({...settings, passingGrade: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0)})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" 
                        />
                        <p className="text-xs text-slate-500 mt-1">Nilai akhir minimum untuk lulus.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Maksimal Pengulangan Kuis</label>
                        <div className="relative">
                          <input 
                            type="number" 
                            placeholder="0"
                            min={1} max={20}
                            value={settings.maxQuizRetries ?? ''}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setSettings({...settings, maxQuizRetries: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0)})}
                            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy pr-12" 
                          />
                          <span className="absolute right-3 top-2.5 text-sm text-slate-500">Kali</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">Bawaan 1–20 kali untuk kuis baru atau tanpa batas khusus, kecuali BNSP.</p>
                      </div>
                    </div>

                    <div className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                      <div>
                        <h3 className="font-bold text-slate-800 text-sm">Distribusi Bobot Penilaian (%)</h3>
                        <p className="text-xs text-slate-500 mb-3">Total ketiga bobot ini harus tepat 100%.</p>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Bobot Kehadiran</label>
                          <div className="relative">
                            <input 
                              type="number" 
                              placeholder="0"
                              value={settings.weightAttendance ?? ''}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setSettings({...settings, weightAttendance: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0)})}
                              className="flex h-9 w-full rounded-md border border-slate-300 bg-white px-3 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy pr-8" 
                            />
                            <span className="absolute right-3 top-2 text-sm text-slate-500">%</span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">Porsi kehadiran dalam nilai akhir.</p>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Bobot Evaluasi Rutin (Tugas/Quiz)</label>
                          <div className="relative">
                            <input 
                              type="number" 
                              placeholder="0"
                              value={settings.weightTaskAndQuiz ?? ''}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setSettings({...settings, weightTaskAndQuiz: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0)})}
                              className="flex h-9 w-full rounded-md border border-slate-300 bg-white px-3 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy pr-8" 
                            />
                            <span className="absolute right-3 top-2 text-sm text-slate-500">%</span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">Porsi tugas dan kuis dalam nilai akhir.</p>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Bobot Project Akhir</label>
                          <div className="relative">
                            <input 
                              type="number" 
                              placeholder="0"
                              value={settings.weightProject ?? ''}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => setSettings({...settings, weightProject: e.target.value === '' ? ('' as any) : (parseInt(e.target.value) || 0)})}
                              className="flex h-9 w-full rounded-md border border-slate-300 bg-white px-3 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy pr-8" 
                            />
                            <span className="absolute right-3 top-2 text-sm text-slate-500">%</span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">Porsi proyek dalam nilai akhir.</p>
                        </div>
                      </div>
                      {(() => {
                        const total = (settings.weightAttendance || 0) + (settings.weightTaskAndQuiz || 0) + (settings.weightProject || 0);
                        if (total !== 100) {
                          return (
                            <p className="text-xs font-bold text-red-600 mt-2">
                              Total saat ini: {total}%. (Harus 100% untuk dapat menyimpan pengaturan).
                            </p>
                          )
                        }
                        return <p className="text-xs font-bold text-emerald-600 mt-2">Total bobot sudah valid (100%).</p>
                      })()}
                    </div>

                    <div className="pt-2">
                      <label className="flex items-center space-x-3 bg-red-50 p-4 rounded-lg border border-red-100">
                        <input 
                          type="checkbox" 
                          checked={settings.maintenanceMode}
                          onChange={(e) => setSettings({...settings, maintenanceMode: e.target.checked})}
                          className="h-5 w-5 rounded border-red-300 text-red-600 focus:ring-red-600"
                        />
                        <div>
                          <span className="block text-sm font-bold text-red-800">Mode Maintenance</span>
                          <span className="block text-xs text-red-600">Tutup sementara Course dan LMS untuk semua orang kecuali Admin. Perubahan berlaku dalam sekitar 1 menit.</span>
                        </div>
                      </label>
                    </div>

                  </div>
                )}

                {/* KEAMANAN TAB */}
                {activeTab === 'keamanan' && (
                  <div className="space-y-5 animate-in fade-in duration-300">
                    <h2 className="text-lg font-bold text-e17-dark mb-4 border-b border-slate-100 pb-2">Pengaturan Keamanan</h2>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Sesi Kedaluwarsa (Timeout)</label>
                        <div className="relative">
                          <input 
                            type="number" 
                            placeholder="0"
                            min={15} max={10080} aria-label="Sesi kedaluwarsa dalam menit"
                            value={settings.idleTimeoutMinutes}
                            onFocus={(e) => e.target.select()}
                            onChange={(e) => setSettings({...settings, idleTimeoutMinutes: Number(e.target.value)})}
                            className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy pr-16" 
                          />
                          <span className="absolute right-3 top-2.5 text-sm text-slate-500">Menit</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">Keluar otomatis setelah {Math.floor(settings.idleTimeoutMinutes / 60)} jam {settings.idleTimeoutMinutes % 60} menit tanpa aktivitas. Batas 15 menit–7 hari, bawaan 12 jam.</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* NOTIFIKASI EMAIL TAB */}
                {activeTab === 'notifikasi' && (
                  <div className="space-y-5 animate-in fade-in duration-300">
                    <h2 className="text-lg font-bold text-e17-dark mb-4 border-b border-slate-100 pb-2">Notifikasi Email</h2>
                    <div className="flex items-start gap-3 bg-blue-50 p-3 rounded-md border border-blue-100 mb-4">
                      <Info className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                      <p className="text-xs text-blue-800">
                        Pengiriman email diatur di server (Vercel), bukan di halaman ini.
                      </p>
                    </div>
                  </div>
                )}

                {/* TEMA TAB */}
                {activeTab === 'tema' && (
                  <div className="space-y-5 animate-in fade-in duration-300">
                    <h2 className="text-lg font-bold text-e17-dark mb-4 border-b border-slate-100 pb-2">Kustomisasi Tema & Tampilan</h2>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Warna Aksen Utama</label>
                        <div className="flex items-center gap-3">
                          <input 
                            type="color" 
                            aria-label="Pilih warna aksen LMS"
                            value={/^#[a-f0-9]{6}$/i.test(settings.accentColor) ? settings.accentColor : '#ffd400'}
                            onChange={(e) => setSettings({...settings, accentColor: e.target.value})}
                            className="h-10 w-20 rounded cursor-pointer border border-slate-300" 
                          />
                          <input 
                            type="text" 
                            aria-label="Kode warna aksen LMS" placeholder="Bawaan"
                            value={settings.accentColor}
                            onChange={(e) => setSettings({...settings, accentColor: e.target.value})}
                            className="flex h-10 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy font-mono" 
                          />
                        </div>
                        <p className="text-xs text-slate-500 mt-2">Warna aksen LMS (#RRGGBB). Kosongkan untuk menggunakan warna bawaan.</p>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-slate-700 mb-1">Logo Institusi URL</label>
                        <input 
                          type="text" 
                          placeholder="https://example.com/logo.png"
                          value={settings.logoUrl}
                          onChange={(e) => setSettings({...settings, logoUrl: e.target.value})}
                          className="flex h-10 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-e17-navy" 
                        />
                        <p className="text-xs text-slate-500 mt-1">Logo di menu dan halaman masuk LMS. Gunakan HTTPS atau kosongkan untuk logo bawaan.</p>
                        {settings.logoUrl.startsWith('https://') && (
                          <div className="mt-3 p-3 border border-slate-200 rounded-md bg-slate-50 flex justify-center">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={settings.logoUrl} alt="Logo Preview" className="max-h-12 object-contain" />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

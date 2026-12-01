"use client"

import * as React from "react"
import { UploadCloud, FileText, CheckCircle2, Loader2, Award, QrCode } from "lucide-react"
import { Button } from "@/components/ui/button"
import { createClient } from "@/utils/supabase/client"
import { certificateFileHref } from "@/lib/private-file-links"
import { toast } from "sonner"
import { issueBatchCertificates } from "../../certificates/actions"

interface CertificateManagerProps {
  batchId: string
  initialTemplateUrl: string | null
  students: any[]
}

export default function CertificateManager({ batchId, initialTemplateUrl, students }: CertificateManagerProps) {
  const supabase = createClient()
  const [templateUrl, setTemplateUrl] = React.useState<string | null>(initialTemplateUrl)
  const [isUploadingTemplate, setIsUploadingTemplate] = React.useState(false)
  const [isGenerating, setIsGenerating] = React.useState(false)
  const [progress, setProgress] = React.useState({ current: 0, total: 0 })
  const [certificates, setCertificates] = React.useState<any[]>([])
  const [isLoadingCerts, setIsLoadingCerts] = React.useState(true)

  React.useEffect(() => {
    fetchCertificates()
  }, [batchId])

  // Bucket template privat: simpan URL lama di database (dipakai server), tampilkan lewat signed URL admin.
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!templateUrl) { setPreviewUrl(null); return }
    const match = templateUrl.match(/\/storage\/v1\/object\/(?:public|sign)\/certificate-templates\/([^?]+)/)
    if (!match) { setPreviewUrl(templateUrl); return }
    let active = true
    supabase.storage.from('certificate-templates').createSignedUrl(decodeURIComponent(match[1]), 3600)
      .then(({ data }) => { if (active) setPreviewUrl(data?.signedUrl ?? null) })
    return () => { active = false }
  }, [templateUrl])

  const fetchCertificates = async () => {
    setIsLoadingCerts(true)
    const { data } = await supabase
      .from('certificates')
      .select('*, enrollments!inner(user_id, users(full_name))')
      .eq('enrollments.batch_id', batchId)
      
    if (data) {
      setCertificates(data)
    }
    setIsLoadingCerts(false)
  }

  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (!file.type.includes('jpeg') && !file.type.includes('jpg')) {
       toast.error("Template harus berupa file JPG/JPEG")
       return
    }

    setIsUploadingTemplate(true)
    try {
      const fileExt = file.name.split('.').pop()
      const fileName = `template_${batchId}_${Date.now()}.${fileExt}`

      const { error: uploadError } = await supabase.storage
        .from('certificate-templates')
        .upload(fileName, file)

      if (uploadError) throw uploadError

      const { data: publicUrlData } = supabase.storage
        .from('certificate-templates')
        .getPublicUrl(fileName)

      const publicUrl = publicUrlData.publicUrl

      // Update batch
      const { error: updateError } = await supabase
        .from('batches')
        .update({ certificate_template_url: publicUrl })
        .eq('id', batchId)

      if (updateError) throw updateError

      setTemplateUrl(publicUrl)
      toast.success("Template sertifikat berhasil diunggah!")
    } catch (err: any) {
      toast.error("Gagal mengunggah template: " + err.message)
    } finally {
      setIsUploadingTemplate(false)
    }
  }

  // Penerbitan sepenuhnya di server: hanya peserta berstatus lulus, nomor dari database,
  // PDF ber-QR disimpan di bucket privat, dan tercatat di audit log.
  const graduatedStudents = students.filter(s => s.status === 'lulus')

  const generateBulkCertificates = async () => {
    if (!templateUrl) {
      toast.error("Silakan unggah template sertifikat terlebih dahulu.")
      return
    }
    if (graduatedStudents.length === 0) {
      toast.error("Belum ada siswa berstatus lulus. Tetapkan kelulusan di menu Nilai terlebih dahulu.")
      return
    }

    if (!confirm(`Terbitkan sertifikat untuk ${graduatedStudents.length} siswa berstatus lulus?`)) return

    setIsGenerating(true)
    setProgress({ current: 0, total: graduatedStudents.length })
    try {
      const result = await issueBatchCertificates(batchId)
      setProgress({ current: graduatedStudents.length, total: graduatedStudents.length })
      if (result.error) {
        toast.error(result.error)
      } else {
        const parts = [`${result.issued} baru`]
        if (result.repaired > 0) parts.push(`${result.repaired} PDF diperbaiki`)
        if (result.skipped > 0) parts.push(`${result.skipped} sudah ada/dicabut`)
        if (result.failed.length > 0) {
          toast.error(`Sebagian gagal (${result.failed.length}): ${result.failed[0].name} - ${result.failed[0].reason}`)
        } else {
          toast.success(`Sertifikat diproses: ${parts.join(', ')}.`)
        }
      }
      fetchCertificates()
    } catch {
      toast.error("Terjadi kesalahan saat menerbitkan sertifikat.")
    } finally {
      setIsGenerating(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="p-6 border-b border-slate-100 bg-slate-50/50">
        <h2 className="text-lg font-bold text-e17-dark flex items-center">
          <Award className="w-5 h-5 mr-2 text-e17-navy" /> Manajemen Sertifikat
        </h2>
        <p className="text-sm text-slate-500 mt-1">Unggah template (JPG) dan terbitkan sertifikat untuk siswa yang telah lulus.</p>
      </div>

      <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Template Section */}
        <div className="space-y-4">
          <h3 className="font-bold text-slate-700">1. Template Sertifikat</h3>
          
          {templateUrl ? (
            <div className="border border-slate-200 rounded-lg overflow-hidden relative group">
              <img src={previewUrl || undefined} alt="Template Sertifikat" className="w-full h-auto object-cover border-b border-slate-200" />
              <div className="p-3 bg-white flex justify-between items-center">
                 <span className="text-xs font-bold text-emerald-600 flex items-center"><CheckCircle2 className="w-4 h-4 mr-1" /> Template Aktif</span>
                 <label className="text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded cursor-pointer transition-colors">
                   <input type="file" accept=".jpg,.jpeg" className="hidden" onChange={handleTemplateUpload} disabled={isUploadingTemplate} />
                   {isUploadingTemplate ? 'Mengganti...' : 'Ganti Template'}
                 </label>
              </div>
            </div>
          ) : (
            <label className="w-full border-2 border-dashed border-slate-300 rounded-lg p-8 flex flex-col items-center justify-center text-center bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
              <input type="file" accept=".jpg,.jpeg" className="hidden" onChange={handleTemplateUpload} disabled={isUploadingTemplate} />
              {isUploadingTemplate ? (
                <>
                  <Loader2 className="h-8 w-8 text-slate-400 mb-3 animate-spin" />
                  <span className="text-sm font-bold text-slate-700">Mengunggah Template...</span>
                </>
              ) : (
                <>
                  <UploadCloud className="h-10 w-10 text-slate-300 mb-3" />
                  <span className="text-sm font-bold text-slate-700">Unggah Template JPG (Lanskap A4)</span>
                  <span className="text-xs text-slate-500 mt-1">Kosongkan area tengah untuk nama siswa</span>
                </>
              )}
            </label>
          )}
        </div>

        {/* Action Section */}
        <div className="space-y-4">
           <h3 className="font-bold text-slate-700">2. Terbitkan Masal</h3>
           <div className="bg-white border border-slate-200 rounded-lg p-5">
              <p className="text-sm text-slate-600 mb-4 leading-relaxed">
                Server membubuhkan nama siswa di tengah template, menambahkan QR Code verifikasi, dan menyimpan PDF untuk setiap siswa <strong>berstatus lulus</strong> ({graduatedStudents.length} siswa).
              </p>
              
              {isGenerating ? (
                 <div className="space-y-2">
                   <div className="flex justify-between text-xs font-bold text-slate-500">
                     <span>Memproses {progress.total} sertifikat di server...</span>
                     <Loader2 className="w-4 h-4 animate-spin" />
                   </div>
                   <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                     <div className="bg-e17-navy h-2.5 rounded-full transition-all duration-300" style={{ width: progress.total > 0 ? `${(progress.current / progress.total) * 100}%` : '0%' }}></div>
                   </div>
                 </div>
              ) : (
                 <Button onClick={generateBulkCertificates} disabled={graduatedStudents.length === 0} className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-12">
                   <Award className="w-5 h-5 mr-2" /> Terbitkan Sertifikat Sekarang
                 </Button>
              )}
           </div>

           <div className="bg-slate-50 border border-slate-200 rounded-lg p-5 mt-6">
              <h4 className="font-bold text-sm text-slate-700 flex items-center mb-3">
                <FileText className="w-4 h-4 mr-2" /> Riwayat Penerbitan
              </h4>
              {isLoadingCerts ? (
                <div className="flex justify-center py-4"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>
              ) : certificates.length === 0 ? (
                <p className="text-xs text-slate-500">Belum ada sertifikat yang diterbitkan untuk kelas ini.</p>
              ) : (
                <div className="space-y-2 max-h-[200px] overflow-y-auto pr-2">
                   {certificates.map(c => (
                     <div key={c.id} className="flex items-center justify-between p-2 bg-white border border-slate-100 rounded text-xs">
                        <div>
                          <p className="font-bold text-slate-700">{c.enrollments?.users?.full_name}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{c.certificate_number}{c.status === 'revoked' ? ' (dicabut)' : ''}</p>
                        </div>
                        <a href={certificateFileHref(c.id)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline font-bold">Lihat PDF</a>
                     </div>
                   ))}
                </div>
              )}
           </div>
        </div>
      </div>
    </div>
  )
}

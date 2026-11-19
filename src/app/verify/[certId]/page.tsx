import * as React from "react"
import Link from "next/link"
import { connection } from "next/server"
import { ShieldCheck, ShieldOff, AlertTriangle, Award, Calendar, Hash, BookOpen, Star, ExternalLink, Layers } from "lucide-react"
import { getPublicCertificate } from "@/lib/public-certificate.server"
import { formatCertificateDate } from "@/lib/public-certificate"

function DetailRow({ icon, label, value, bold, mono }: {
  icon: React.ReactNode; label: string; value: string; bold?: boolean; mono?: boolean
}) {
  return (
    <div className="py-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2 text-sm text-slate-500 font-medium shrink-0">{icon} {label}</div>
      <span className={`text-sm text-right ${bold ? "font-bold text-e17-dark" : "text-slate-700"} ${mono ? "font-mono text-xs" : ""}`}>{value}</span>
    </div>
  )
}

export default async function VerifyCertificatePage({
  params,
}: {
  params: Promise<{ certId: string }>
}) {
  const { certId } = await params
  await connection()
  const result = await getPublicCertificate(certId)

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-slate-100 flex flex-col font-sans">
      <header className="bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/login" className="flex items-center gap-2.5">
            <div className="h-9 w-9 bg-e17-navy rounded-lg flex items-center justify-center shadow-sm">
              <Award className="h-5 w-5 text-yellow-400" />
            </div>
            <div>
              <span className="text-base font-black text-e17-dark tracking-tight">E17 Course</span>
              <p className="text-[10px] text-slate-500 leading-none font-medium">Learning Management System</p>
            </div>
          </Link>
          <span className="text-xs text-slate-500 font-medium bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200">Halaman Verifikasi Publik</span>
        </div>
      </header>

      <main className="flex-1 flex items-start justify-center px-4 py-12">
        <div className="w-full max-w-2xl space-y-6">

          {result.state === "found" && result.data.status === "valid" && (
            <>
              <div className="bg-emerald-600 text-white rounded-2xl p-6 flex items-center gap-5 shadow-lg">
                <div className="h-16 w-16 bg-white/20 rounded-full flex items-center justify-center shrink-0">
                  <ShieldCheck className="h-9 w-9 text-white" />
                </div>
                <div>
                  <p className="text-sm font-bold uppercase tracking-wider opacity-80 mb-1">Status Verifikasi</p>
                  <h1 className="text-2xl font-black">Status Tercatat: Valid</h1>
                  <p className="text-sm opacity-80 mt-1">Sertifikat ini tercatat dengan status valid pada sistem data E17 Course.</p>
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="bg-slate-900 p-8 flex flex-col items-center text-center relative overflow-hidden">
                  <div className="absolute top-0 right-0 w-48 h-48 bg-yellow-400/10 rounded-full blur-2xl -translate-y-12 translate-x-12 pointer-events-none" />
                  <Award className="h-14 w-14 text-yellow-400 mb-3" />
                  <h2 className="text-white text-xl font-black mb-1">{result.data.programName}</h2>
                  <p className="text-slate-300 text-sm">{result.data.batchName}</p>
                </div>
                <div className="p-6 divide-y divide-slate-100">
                  <DetailRow icon={<Star className="h-4 w-4 text-amber-500" />} label="Nama Penerima" value={result.data.recipientName} bold />
                  <DetailRow icon={<Hash className="h-4 w-4 text-blue-800" />} label="Nomor Sertifikat" value={result.data.certificateNumber} mono />
                  <DetailRow icon={<BookOpen className="h-4 w-4 text-blue-800" />} label="Program" value={result.data.programName} />
                  <DetailRow icon={<Layers className="h-4 w-4 text-blue-800" />} label="Batch" value={result.data.batchName} />
                  <DetailRow icon={<Calendar className="h-4 w-4 text-blue-800" />} label="Tanggal Terbit" value={formatCertificateDate(result.data.issuedAt)} />
                </div>
              </div>
              <p className="text-center text-xs text-slate-400">Diverifikasi oleh sistem E17 Course</p>
            </>
          )}

          {result.state === "found" && result.data.status === "revoked" && (
            <>
              <div className="bg-red-600 text-white rounded-2xl p-6 flex items-center gap-5 shadow-lg">
                <div className="h-16 w-16 bg-white/20 rounded-full flex items-center justify-center shrink-0">
                  <ShieldOff className="h-9 w-9 text-white" />
                </div>
                <div>
                  <p className="text-sm font-bold uppercase tracking-wider opacity-80 mb-1">Status Verifikasi</p>
                  <h1 className="text-2xl font-black">Status Tercatat: Dicabut</h1>
                  <p className="text-sm opacity-80 mt-1">Sertifikat ini tercatat dengan status telah dicabut pada sistem data E17 Course.</p>
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-red-200 shadow-sm overflow-hidden">
                <div className="bg-slate-900 p-8 flex flex-col items-center text-center relative">
                  <Award className="h-14 w-14 text-slate-500 mb-3 opacity-30" />
                  <h2 className="text-white text-xl font-black mb-1 opacity-30">{result.data.programName}</h2>
                  <p className="text-slate-400 text-sm opacity-30">{result.data.batchName}</p>
                  <div className="absolute inset-0 bg-red-900/50 flex items-center justify-center">
                    <span className="text-3xl font-black text-red-300 rotate-[-12deg] tracking-widest border-4 border-red-300 px-6 py-2 rounded">DICABUT</span>
                  </div>
                </div>
                <div className="p-6 divide-y divide-slate-100">
                  <DetailRow icon={<Star className="h-4 w-4 text-slate-400" />} label="Nama Penerima" value={result.data.recipientName} bold />
                  <DetailRow icon={<Hash className="h-4 w-4 text-slate-400" />} label="Nomor Sertifikat" value={result.data.certificateNumber} mono />
                  <DetailRow icon={<BookOpen className="h-4 w-4 text-slate-400" />} label="Program" value={result.data.programName} />
                  <DetailRow icon={<Layers className="h-4 w-4 text-slate-400" />} label="Batch" value={result.data.batchName} />
                  <DetailRow icon={<Calendar className="h-4 w-4 text-slate-400" />} label="Tanggal Terbit" value={formatCertificateDate(result.data.issuedAt)} />
                </div>
              </div>
              <p className="text-center text-xs text-slate-400">Diverifikasi oleh sistem E17 Course</p>
            </>
          )}

          {result.state === "not_found" && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 flex flex-col items-center text-center">
              <div className="h-20 w-20 bg-slate-100 rounded-full flex items-center justify-center mb-6">
                <AlertTriangle className="h-10 w-10 text-slate-400" />
              </div>
              <h1 className="text-xl font-bold text-e17-dark mb-2">Sertifikat Tidak Ditemukan</h1>
              <p className="text-sm text-slate-500 mb-2 max-w-sm leading-relaxed">
                Nomor atau kode verifikasi sertifikat tidak ditemukan dalam sistem database E17 Course.
              </p>
              <p className="text-xs text-slate-400">Periksa kembali nomor sertifikat atau hubungi penyelenggara E17 Course.</p>
            </div>
          )}

          {result.state === "unavailable" && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-12 flex flex-col items-center text-center">
              <div className="h-20 w-20 bg-slate-100 rounded-full flex items-center justify-center mb-6">
                <AlertTriangle className="h-10 w-10 text-amber-500" />
              </div>
              <h1 className="text-xl font-bold text-e17-dark mb-2">Informasi Tidak Tersedia</h1>
              <p className="text-sm text-slate-500 mb-2 max-w-sm leading-relaxed">
                Informasi verifikasi sertifikat tidak dapat ditampilkan saat ini.
              </p>
              <p className="text-xs text-slate-400">Silakan coba beberapa saat lagi atau hubungi penyelenggara E17 Course.</p>
            </div>
          )}

          <div className="text-center">
            <Link href="/login" className="text-xs text-blue-700 hover:underline font-medium inline-flex items-center gap-1">
              <ExternalLink className="h-3 w-3" /> Masuk ke E17 Course
            </Link>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center">
        <p className="text-xs text-slate-400">Hak Cipta 2026 E17 Course. Halaman ini dapat diakses publik tanpa login.</p>
      </footer>
    </div>
  )
}

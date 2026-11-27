import Link from "next/link"
import { ArrowRight, Bot, Lock, Megaphone, Sparkles } from "lucide-react"

/**
 * Pemilih asisten AI untuk portal Admin dan Mentor. Halaman pemanggil sudah memverifikasi
 * peran di server; komponen ini hanya menampilkan kartu sesuai peran.
 */
export function AssistantPicker({ role }: { role: "admin" | "mentor" }) {
  const base = role === "admin" ? "/admin/asisten" : "/mentor/asisten"
  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <div className="border-b border-slate-200 pb-5">
        <div className="flex items-center gap-2 mb-1">
          <Sparkles className="h-6 w-6 text-amber-500" />
          <h1 className="text-2xl font-bold tracking-tight text-e17-dark">Asisten AI</h1>
        </div>
        <p className="text-sm text-slate-500">
          {role === "admin"
            ? "Pilih asisten. Semua keluaran AI berupa draf yang wajib ditinjau manusia sebelum dipakai."
            : "Asisten untuk batch yang Anda bimbing. Semua keluaran AI berupa draf yang wajib Anda tinjau sebelum terbit."}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Link
          href={`${base}/pembelajaran`}
          className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:border-slate-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-e17-navy"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-e17-navy text-e17-primary">
              <Bot className="h-6 w-6" />
            </div>
            <ArrowRight className="h-5 w-5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-700" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-e17-dark">Asisten Pembelajaran</h2>
          <p className="mt-1 text-sm text-slate-600">
            Tanya panduan dengan sitasi sumber, susun draf kuis pilihan ganda dari materi sesi, lalu tinjau dan terbitkan ke LMS.
          </p>
          <ul className="mt-4 space-y-1 text-xs text-slate-500">
            <li>• Jawaban hanya dari panduan dan materi berizin</li>
            <li>• Draf kuis bertingkat revisi dengan persetujuan manusia</li>
            <li>• {role === "admin" ? "Semua batch" : "Hanya batch yang ditugaskan kepada Anda"}</li>
          </ul>
        </Link>

        {role === "admin" && (
          <div
            aria-disabled="true"
            className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-200 text-slate-500">
                <Megaphone className="h-6 w-6" />
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                <Lock className="h-3 w-3" /> Segera hadir
              </span>
            </div>
            <h2 className="mt-4 text-lg font-bold text-slate-600">Asisten Administrasi</h2>
            <p className="mt-1 text-sm text-slate-500">
              Ringkasan laporan dan draf pengumuman batch. Khusus admin; akan dibangun pada langkah berikutnya.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

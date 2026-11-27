import { ShieldAlert } from "lucide-react"

/** Panel akses ditolak yang dirender di server (halaman tidak memuat data apa pun). */
export function AssistantAccessDenied({ message }: { message?: string }) {
  return (
    <div className="max-w-xl mx-auto mt-16 rounded-2xl border border-red-200 bg-red-50 p-8 text-center" role="alert">
      <ShieldAlert className="mx-auto h-10 w-10 text-red-500" />
      <h1 className="mt-3 text-lg font-bold text-red-800">Akses ditolak</h1>
      <p className="mt-2 text-sm text-red-700">
        {message ?? "Asisten AI hanya tersedia untuk admin konten dan mentor pada batch yang ditugaskan."}
      </p>
    </div>
  )
}

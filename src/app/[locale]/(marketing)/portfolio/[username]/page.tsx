import * as React from "react"
import Link from "next/link"
import { connection } from "next/server"
import { Award, CheckCircle, ExternalLink, User, AlertCircle, Calendar, Hash } from "lucide-react"
import { getPublicPortfolio } from "@/lib/public-portfolio.server"
import { formatCertificateDate } from "@/lib/public-certificate"

export default async function PublicPortfolioPage({
  params,
}: {
  params: Promise<{ locale: string; username: string }>
}) {
  const { locale, username } = await params
  await connection()
  const result = await getPublicPortfolio(username)

  const homeHref = locale === "en" ? "/en" : "/"

  if (result.state === "not_found") {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center px-4 font-sans pt-28 pb-16">
        <div className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-12 flex flex-col items-center text-center max-w-sm w-full">
          <div className="h-20 w-20 bg-[var(--color-bg-soft)] rounded-full flex items-center justify-center mb-6">
            <User className="h-10 w-10 text-[var(--color-muted-light)]" />
          </div>
          <h1 className="text-xl font-bold text-[var(--color-ink)] mb-2">Profil Tidak Ditemukan</h1>
          <p className="text-sm text-[var(--color-muted)] mb-6">
            Portofolio yang Anda cari tidak tersedia atau berstatus privat.
          </p>
          <Link
            href={homeHref}
            className="text-sm font-semibold text-[var(--color-signal-hover)] hover:text-[var(--color-signal-active)] transition-colors"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    )
  }

  if (result.state === "unavailable") {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center px-4 font-sans pt-28 pb-16">
        <div className="bg-white rounded-2xl border border-[var(--color-cream-line)] shadow-sm p-12 flex flex-col items-center text-center max-w-sm w-full">
          <div className="h-20 w-20 bg-[var(--color-bg-soft)] rounded-full flex items-center justify-center mb-6">
            <AlertCircle className="h-10 w-10 text-amber-500" />
          </div>
          <h1 className="text-xl font-bold text-[var(--color-ink)] mb-2">Layanan Tidak Tersedia</h1>
          <p className="text-sm text-[var(--color-muted)] mb-6">
            Terjadi kendala saat memuat portofolio. Silakan coba beberapa saat lagi.
          </p>
          <Link
            href={homeHref}
            className="text-sm font-semibold text-[var(--color-signal-hover)] hover:text-[var(--color-signal-active)] transition-colors"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    )
  }

  const { fullName, tagline, bio, certificates } = result.data

  return (
    <div className="min-h-screen bg-[var(--color-bg)] font-sans pt-28 pb-16 px-4">
      <main className="max-w-4xl mx-auto space-y-8">
        {/* Navigation & Context Bar */}
        <div className="flex items-center justify-between">
          <Link
            href={homeHref}
            className="text-sm font-semibold text-[var(--color-signal-hover)] hover:text-[var(--color-signal-active)] flex items-center gap-1.5 transition-colors"
          >
            Kembali ke Beranda
          </Link>
          <span className="text-xs text-slate-500 font-medium bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200">
            Portofolio Publik
          </span>
        </div>

        {/* Profile Card Hero */}
        <div className="bg-[var(--color-ink)] rounded-2xl p-8 text-white relative overflow-hidden shadow-lg">
          <div className="absolute top-0 right-0 w-64 h-64 bg-[var(--color-signal)]/10 rounded-full blur-3xl -translate-y-20 translate-x-20 pointer-events-none" />
          <div className="relative z-10 flex flex-col gap-4">
            <div>
              <h1 className="text-2xl md:text-3xl font-black">{fullName}</h1>
              {tagline && (
                <p className="text-[var(--color-line-strong)] font-medium mt-1">{tagline}</p>
              )}
            </div>
            {bio && (
              <p className="text-sm text-[var(--color-muted-light)] leading-relaxed max-w-2xl whitespace-pre-wrap">
                {bio}
              </p>
            )}
          </div>
        </div>

        {/* Certificates Section */}
        <div className="space-y-4">
          <h2 className="text-lg font-bold text-[var(--color-ink)] flex items-center gap-2">
            <Award className="h-5 w-5 text-[var(--color-signal)]" /> Sertifikat
          </h2>

          {certificates.length === 0 ? (
            <div className="bg-white border border-[var(--color-cream-line)] rounded-2xl p-8 text-center text-sm text-[var(--color-muted)] shadow-sm">
              Belum ada sertifikat valid yang tercatat untuk portofolio ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {certificates.map((cert) => (
                <div
                  key={cert.certificateNumber}
                  className="bg-white border border-[var(--color-cream-line)] rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between"
                >
                  <div className="bg-[var(--color-ink-2)] px-6 py-5 flex items-center justify-between gap-4">
                    <div>
                      <h3 className="text-white font-black text-base">{cert.programName}</h3>
                      <p className="text-[var(--color-muted-light)] text-sm">{cert.batchName}</p>
                    </div>
                    <span className="flex items-center gap-1 bg-emerald-500/20 text-emerald-400 text-xs font-bold px-2 py-1 rounded-full border border-emerald-500/30 shrink-0">
                      <CheckCircle className="h-3 w-3" /> Status tercatat: Valid
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-2 text-sm">
                      <div>
                        <p className="text-xs text-[var(--color-muted)] font-medium flex items-center gap-1">
                          <Hash className="h-3 w-3" /> Nomor Sertifikat
                        </p>
                        <p className="font-mono text-xs text-[var(--color-ink)] bg-[var(--color-bg-soft)] px-2 py-1 rounded border border-[var(--color-cream-line)] mt-1">
                          {cert.certificateNumber}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[var(--color-muted)] font-medium flex items-center gap-1">
                          <Calendar className="h-3 w-3" /> Tanggal Terbit
                        </p>
                        <p className="font-medium text-xs text-[var(--color-ink)] mt-0.5">
                          {formatCertificateDate(cert.issuedAt)}
                        </p>
                      </div>
                    </div>

                    <Link
                      href={`/verify/${encodeURIComponent(cert.certificateNumber)}`}
                      prefetch={false}
                      className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl border border-[var(--color-cream-line)] text-xs font-bold text-[var(--color-muted)] hover:border-[var(--color-signal)] hover:text-[var(--color-signal-hover)] hover:bg-[var(--color-signal)]/10 transition-all"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Lihat status sertifikat
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="border-t border-[var(--color-cream-line)] bg-white py-4 text-center mt-10">
        <p className="text-xs text-[var(--color-muted)]">Portofolio publik E17 Course — dapat diakses tanpa login</p>
      </footer>
    </div>
  )
}

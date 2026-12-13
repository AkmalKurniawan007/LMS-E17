"use client"

import Link from "next/link"
import { useActionState, useEffect, useState, Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { AlertCircle, Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { sanitizeLmsNextPath } from '@/lib/lms-auth-redirect'
import { buildGoogleOAuthStartUrl, resolveGoogleAuthErrorMessage } from '@/lib/google-oauth'
import { login } from "./actions"

const initialState = {
  error: null as string | null,
  success: false,
  redirectUrl: null as string | null,
}

function LoginForm() {
  const [state, formAction, isPending] = useActionState(login, initialState)
  const router = useRouter()
  const searchParams = useSearchParams()
  const isIdleExpired = searchParams.get('reason') === 'idle'
  const nextValues = searchParams.getAll('next')
  const rawNext = nextValues.length === 1 ? nextValues[0] : null
  const safeNext = sanitizeLmsNextPath(rawNext)
  const urlErrorMessage = resolveGoogleAuthErrorMessage(searchParams.get('error'))

  const [googleError, setGoogleError] = useState("")
  const [isGoogleLoading, setIsGoogleLoading] = useState(false)

  useEffect(() => {
    if (state?.success && state?.redirectUrl) {
      router.push(state.redirectUrl)
      router.refresh()
    }
  }, [state, router])

  const handleGoogleLogin = async () => {
    setGoogleError("")
    setIsGoogleLoading(true)
    try {
      const startUrl = buildGoogleOAuthStartUrl({
        flow: 'lms',
        next: rawNext,
      })
      if (typeof window.location.assign === 'function') {
        window.location.assign(startUrl)
      } else {
        window.location.href = startUrl
      }
    } catch {
      setGoogleError("Terjadi kesalahan saat memulai autentikasi Google.")
      setIsGoogleLoading(false)
    }
  }

  const displayedGoogleError = googleError || (!state?.error ? urlErrorMessage : null)

  return (
    <div className="w-full">
      <div className="mb-8">
        <h2 className="text-3xl font-bold tracking-tight text-slate-900">
          Selamat Datang Kembali
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Masuk ke akun Anda untuk melanjutkan pembelajaran.
        </p>
      </div>

      {isIdleExpired && (
        <div className="mb-6 p-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
          <Clock className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-bold">Sesi Anda Telah Berakhir</p>
            <p className="mt-0.5 text-xs text-amber-700">Sesi berakhir karena tidak ada aktivitas. Silakan masuk kembali untuk melanjutkan.</p>
          </div>
        </div>
      )}

      <div className="mb-6">
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={isPending || isGoogleLoading}
          className="w-full h-11 flex items-center justify-center gap-3 border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 rounded-xl text-slate-800 font-semibold text-sm transition-all disabled:opacity-50 cursor-pointer shadow-sm"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
          </svg>
          <span>{isGoogleLoading ? "Menghubungkan ke Google..." : "Lanjutkan dengan Google"}</span>
        </button>
      </div>

      {displayedGoogleError && (
        <div role="alert" className="mb-6 p-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
          <p>{displayedGoogleError}</p>
        </div>
      )}

      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-slate-200"></div>
        </div>
        <div className="relative flex justify-center text-sm">
          <span className="px-4 bg-white text-slate-500 text-xs font-bold uppercase tracking-widest">atau dengan email</span>
        </div>
      </div>

      <form className="space-y-6" action={formAction}>
        <input type="hidden" name="next" value={safeNext ?? ""} />

        {state?.error && (
          <div role="alert" className="p-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
            <AlertCircle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
            <p>{state.error}</p>
          </div>
        )}

        <div className="space-y-5">
          <div>
            <label htmlFor="email-address" className="block text-sm font-semibold text-slate-700 mb-1.5">
              Alamat Email
            </label>
            <Input
              id="email-address"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="nama@email.com"
              className="h-11"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-sm font-semibold text-slate-700 mb-1.5">
              Kata Sandi
            </label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="••••••••"
              className="h-11"
            />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center">
            <input
              id="remember-me"
              name="remember-me"
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-e17-navy focus:ring-e17-navy"
            />
            <label htmlFor="remember-me" className="ml-2 block text-sm text-slate-700">
              Ingat saya
            </label>
          </div>

          <div className="text-sm">
            <Link href="/forgot-password" className="font-medium text-e17-navy hover:text-e17-navy-hover transition-colors">
              Lupa kata sandi?
            </Link>
          </div>
        </div>

        <div>
          <Button
            type="submit"
            variant="orange"
            className="w-full h-12 text-base font-bold shadow-md hover:shadow-lg transition-all"
            disabled={isPending || isGoogleLoading}
          >
            {isPending || isGoogleLoading ? "Memproses..." : "Masuk ke Dashboard"}
          </Button>
        </div>
      </form>

      <p className="mt-6 text-center text-sm text-slate-600">
        Belum punya akun?{" "}
        <Link
          href="/pembeli/register"
          className="font-semibold text-e17-navy hover:text-e17-navy-hover hover:underline transition-colors"
        >
          Daftar akun pembeli
        </Link>
      </p>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="flex justify-center p-8"><div className="animate-spin h-8 w-8 border-4 border-slate-300 border-t-slate-800 rounded-full"></div></div>}>
      <LoginForm />
    </Suspense>
  )
}

"use client"

import * as React from "react"
import Link from "next/link"
import { useActionState } from "react"
import { useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CheckCircle, Loader2, ArrowLeft, AlertCircle } from "lucide-react"
import { getRecoveryContext, recoveryState, singleRecoveryString, type RecoveryState } from "@/lib/password-recovery"
import { resetPassword } from "./actions"

function ForgotPasswordForm() {
  const search = useSearchParams()
  const context = getRecoveryContext({
    context: singleRecoveryString(search, 'context'),
    locale: singleRecoveryString(search, 'locale'),
    next: search.getAll('next').length > 1 ? '/?error=invalid_selection' : singleRecoveryString(search, 'next'),
  })
  const submit = async (_prev: RecoveryState, data: FormData): Promise<RecoveryState> => {
    try { return await resetPassword(null, data) }
    catch { return recoveryState('request_unavailable', context) }
  }
  const [state, formAction, isPending] = useActionState(submit, recoveryState('idle', context))

  if (state.status === 'request_accepted') {
    return (
      <div className="mt-8 flex flex-col items-center text-center animate-in fade-in zoom-in-95 duration-500" role="status">
        <div className="h-20 w-20 bg-emerald-100 rounded-full flex items-center justify-center mb-5">
          <CheckCircle className="h-10 w-10 text-emerald-600" />
        </div>
        <h2 className="text-xl font-bold text-e17-dark mb-2">Permintaan Diterima</h2>
        <p className="text-sm text-slate-600 mb-6 leading-relaxed">{state.message}</p>
        <Link href={state.loginHref}>
          <Button variant="orange" className="font-bold shadow-md w-full">
            <ArrowLeft className="h-4 w-4 mr-2" /> Kembali ke Halaman Masuk
          </Button>
        </Link>
        <a href={context.requestHref} className="mt-4 text-xs text-e17-navy hover:underline font-medium">Minta tautan lagi</a>
      </div>
    )
  }

  return (
    <form className="mt-8 space-y-6" action={formAction}>
      <input type="hidden" name="context" value={context.context} />
      <input type="hidden" name="locale" value={context.locale} />
      {context.next !== null && <input type="hidden" name="next" value={context.next} />}
      {state.error && (
        <div role="alert" className="p-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /><p>{state.error}</p>
        </div>
      )}
      <div className="space-y-4">
        <p className="text-sm text-slate-600 text-center mb-4 leading-relaxed">
          Masukkan alamat email akun Anda. Jika memenuhi syarat, Anda akan menerima tautan untuk mengatur ulang kata sandi.
        </p>
        <div>
          <label htmlFor="email-address" className="block text-sm font-medium text-slate-700 mb-1">Alamat Email</label>
          <Input id="email-address" name="email" type="email" autoComplete="email" required maxLength={254}
            placeholder="nama@email.com" disabled={isPending} />
        </div>
      </div>
      <Button type="submit" variant="orange" className="w-full h-11 text-base font-bold shadow-md" disabled={isPending}>
        {isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Mengirim...</> : "Kirim Tautan Reset"}
      </Button>
      <div className="text-center mt-4">
        <Link href={context.loginHref} className="text-sm font-medium text-e17-navy hover:text-e17-navy-hover transition-colors flex items-center justify-center gap-1">
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Halaman Masuk
        </Link>
      </div>
    </form>
  )
}

export default function ForgotPasswordPage() {
  return <React.Suspense fallback={<div className="text-center text-sm mt-8 text-slate-500">Memuat...</div>}><ForgotPasswordForm /></React.Suspense>
}

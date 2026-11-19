"use client"

import { useActionState, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AlertCircle, Loader2 } from "lucide-react"
import { getRecoveryContext, recoveryState, singleRecoveryString, validRecoveryProof, type RecoveryState } from "@/lib/password-recovery"
import { updatePassword } from "./actions"

export default function UpdatePasswordForm() {
  const router = useRouter()
  const search = useSearchParams()
  const context = getRecoveryContext({
    context: singleRecoveryString(search, 'context'),
    locale: singleRecoveryString(search, 'locale'),
    next: search.getAll('next').length > 1 ? '/?error=invalid_selection' : singleRecoveryString(search, 'next'),
  })
  const proof = singleRecoveryString(search, 'token_hash')
  const supported = validRecoveryProof(proof) && singleRecoveryString(search, 'type') === 'recovery'
    && !search.has('error') && !search.has('error_description') && !search.has('code')
  const submit = async (_prev: RecoveryState, data: FormData): Promise<RecoveryState> => {
    try { return await updatePassword(null, data) }
    catch { return recoveryState('unknown', context) } // Transport loss after a POST may mean the proof was consumed.
  }
  const [state, formAction, isPending] = useActionState(submit, recoveryState('idle', context))

  useEffect(() => {
    if (state.status === 'updated') router.replace(state.loginHref)
  }, [state, router])

  if (!supported || state.terminal) {
    const result = supported && state.terminal ? state : recoveryState('invalid_proof', context)
    return (
      <div className="mt-8 text-center animate-in fade-in" role="status">
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl mb-6">
          <AlertCircle className="h-8 w-8 text-e17-navy mx-auto mb-2" />
          <p className="text-sm text-slate-800 font-medium">{result.message || result.error}</p>
        </div>
        <Link href={result.requestHref} className="block text-sm font-bold text-e17-navy hover:underline mb-4">Minta Tautan Baru</Link>
        <Link href={result.loginHref} className="text-sm text-slate-600 hover:underline">Kembali ke Halaman Masuk</Link>
      </div>
    )
  }

  return (
    <form className="mt-8 space-y-6" action={formAction}>
      <input type="hidden" name="token_hash" value={proof!} />
      <input type="hidden" name="context" value={context.context} />
      <input type="hidden" name="locale" value={context.locale} />
      {context.next !== null && <input type="hidden" name="next" value={context.next} />}
      {state.error && (
        <div role="alert" className="p-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" /><p>{state.error}</p>
        </div>
      )}
      <div className="space-y-4">
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1">Kata Sandi Baru</label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required placeholder="Min. 6 karakter"
            minLength={6} maxLength={128} disabled={isPending} />
        </div>
        <div>
          <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-700 mb-1">Konfirmasi Kata Sandi Baru</label>
          <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required placeholder="Ketik ulang kata sandi"
            minLength={6} maxLength={128} disabled={isPending} />
        </div>
      </div>
      <Button type="submit" variant="orange" className="w-full h-11 text-base font-bold shadow-md" disabled={isPending}>
        {isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Menyimpan...</> : "Perbarui Kata Sandi"}
      </Button>
    </form>
  )
}

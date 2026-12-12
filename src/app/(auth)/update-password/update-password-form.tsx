"use client"

import { useActionState } from "react"
import { useSearchParams } from "next/navigation"
import { useLocale, useTranslations } from "next-intl"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PasswordInput } from "@/components/ui/password-input"
import MarketingAuthShell from "@/components/marketing/auth/MarketingAuthShell"
import { authButtonClass, authInputClass, authLabelClass } from "@/components/marketing/auth/styles"
import { AlertCircle, CheckCircle, Loader2 } from "lucide-react"
import { getRecoveryContext, recoveryPasswordMin, recoveryState, singleRecoveryString, validRecoveryProof, type RecoveryState } from "@/lib/password-recovery"
import { updatePassword, verifyRecoveryLink } from "./actions"

export default function UpdatePasswordForm() {
  const search = useSearchParams()
  const flow = singleRecoveryString(search, 'flow')
  const invitation = singleRecoveryString(search, 'context') === 'lms' && (flow === 'bootcamp' || flow === 'setup') ? flow : undefined
  return (
    <>
      <div className="text-center mb-6">
        <h2 className="text-2xl font-extrabold text-slate-900 drop-shadow-sm">
          {invitation ? 'Buat Kata Sandi' : 'Perbarui Kata Sandi'}
        </h2>
      </div>
      <RecoveryForm search={search} invitation={invitation} />
    </>
  )
}

export function MarketingUpdatePasswordForm() {
  const search = useSearchParams()
  const locale = useLocale()
  const t = useTranslations('Auth')
  return (
    <MarketingAuthShell variant="recovery" title={t('reset_title')}>
      <RecoveryForm search={search} marketing={{ locale, t }} />
    </MarketingAuthShell>
  )
}

function RecoveryForm({ search, invitation, marketing }: {
  search: ReturnType<typeof useSearchParams>
  invitation?: 'bootcamp' | 'setup'
  marketing?: { locale: string; t: ReturnType<typeof useTranslations<'Auth'>> }
}) {
  const context = getRecoveryContext({
    context: marketing ? 'marketing' : singleRecoveryString(search, 'context'),
    locale: marketing?.locale ?? singleRecoveryString(search, 'locale'),
    next: search.getAll('next').length > 1 ? '/?error=invalid_selection' : singleRecoveryString(search, 'next'),
  })
  const minPassword = recoveryPasswordMin(context.context)
  const copy = (key: string, fallback: string, values?: { min: number }) => marketing?.t(key, values) ?? fallback
  const buttonClass = marketing ? authButtonClass : 'w-full h-11 text-base font-bold shadow-md'
  const labelClass = marketing ? authLabelClass : 'block text-sm font-medium text-slate-700 mb-1'
  const passwordProps = {
    native: !!marketing,
    className: marketing ? authInputClass : undefined,
    showLabel: copy('show_password', 'Tampilkan kata sandi'),
    hideLabel: copy('hide_password', 'Sembunyikan kata sandi'),
    autoComplete: 'new-password',
    minLength: minPassword,
    maxLength: 128,
    required: true,
  }
  const proof = singleRecoveryString(search, 'token_hash')
  const hasError = search.has('error') || search.has('error_description') || search.has('code')
  const supported = validRecoveryProof(proof) && singleRecoveryString(search, 'type') === 'recovery' && !hasError
  const clean = !search.has('token_hash') && !search.has('type') && !hasError
  const submit = async (prev: RecoveryState, data: FormData): Promise<RecoveryState> => {
    if (prev.terminal) return prev
    if (supported && prev.status === 'idle') {
      const params = new URLSearchParams({ context: context.context, locale: context.locale })
      if (context.next !== null) params.set('next', context.next)
      const verification = new FormData()
      for (const [name, value] of params) verification.set(name, value)
      verification.set('token_hash', proof)
      let result: RecoveryState
      try { result = await verifyRecoveryLink(null, verification) }
      catch { result = recoveryState('invalid_proof', context) }
      // Keep the cosmetic marker in the clean URL, not in the verification payload.
      if (invitation) params.set('flow', invitation)
      window.history.replaceState(null, '', `?${params}`)
      return result
    }
    if (!clean || (prev.status !== 'verified' && prev.status !== 'validation_error')) return recoveryState('invalid_proof', context)
    try {
      data.delete('username') // The verified address is an autofill hint, not an update input.
      const result = await updatePassword(null, data)
      return result.status === 'validation_error' && prev.email ? { ...result, email: prev.email } : result
    } catch { return recoveryState('unknown', context) } // Transport loss after a POST may mean the password changed.
  }
  const [state, formAction, isPending] = useActionState(submit, recoveryState('idle', context))

  if (state.status === 'updated') {
    const toLogin = state.loginHref.includes('/login')
    return (
      <div className="mt-8 text-center animate-in fade-in" role="status">
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl mb-6">
          <CheckCircle className="h-8 w-8 text-emerald-600 mx-auto mb-2" aria-hidden />
          <p className="text-base font-bold text-slate-900">{invitation ? 'Kata sandi berhasil dibuat' : copy('reset_success', 'Kata sandi berhasil diganti')}</p>
          <p className="text-sm text-slate-700 mt-1">
            {copy('reset_link_used', 'Tautan ini sudah tidak berlaku.')} {toLogin
              ? copy('reset_success_login', 'Silakan masuk dengan kata sandi baru Anda.')
              : copy('reset_success_home', 'Gunakan kata sandi baru saat masuk berikutnya.')}
          </p>
        </div>
        <Link href={state.loginHref} className={`inline-flex items-center justify-center ${marketing ? authButtonClass : 'w-full h-11 rounded-md bg-e17-navy text-white text-base font-bold hover:opacity-90'}`}>
          {toLogin ? copy('reset_login_now', 'Masuk Sekarang') : copy('reset_go_home', 'Ke Beranda')}
        </Link>
      </div>
    )
  }

  const ready = clean && (state.status === 'verified' || state.status === 'validation_error')
  if (state.terminal || (!supported && !ready && !isPending)) {
    const result = state.terminal ? state : recoveryState('invalid_proof', context)
    return (
      <div className="mt-8 text-center animate-in fade-in" role="status">
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl mb-6">
          <AlertCircle className="h-8 w-8 text-e17-navy mx-auto mb-2" aria-hidden />
          <p className="text-sm text-slate-800 font-medium">{copy(`reset_error_${result.status}`, result.message || result.error || '')}</p>
        </div>
        <Link href={result.requestHref} className="block text-sm font-bold text-e17-navy hover:underline mb-4">{copy('reset_request_new', 'Minta Tautan Baru')}</Link>
        <Link href={result.loginHref} className="text-sm text-slate-600 hover:underline">{copy('fp_back_login', 'Kembali ke Halaman Masuk')}</Link>
      </div>
    )
  }

  if (!ready) return (
    <form className="mt-8 space-y-6" action={formAction}>
      <p className="text-center text-sm text-slate-700 font-medium">
        {invitation ? `Verifikasi tautan undangan ini untuk membuat kata sandi akun ${invitation === 'bootcamp' ? 'Bootcamp ' : ''}Anda.` : copy('reset_verify_intro', 'Verifikasi tautan pemulihan ini sebelum membuat kata sandi baru.')}
      </p>
      <Button type="submit" variant={marketing ? 'default' : 'orange'} className={buttonClass} disabled={isPending || !supported || state.status !== 'idle'}>
        {isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden /> {copy('reset_verifying', 'Memverifikasi...')}</> : (invitation ? 'Lanjutkan' : copy('reset_continue', 'Lanjutkan Reset'))}
      </Button>
    </form>
  )

  return (
    <form className="mt-8 space-y-6" action={formAction}>
      <p className="text-center text-sm text-slate-700 font-medium">{copy('reset_enter_password', 'Masukkan kata sandi baru untuk akun Anda.')}</p>
      {state.email && <input type="hidden" name="username" autoComplete="username" value={state.email} readOnly />}
      <input type="hidden" name="context" value={context.context} />
      <input type="hidden" name="locale" value={context.locale} />
      {context.next !== null && <input type="hidden" name="next" value={context.next} />}
      {state.error && (
        <div role="alert" className="p-3 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden /><p>{copy('reset_error_validation_error', state.error, { min: minPassword })}</p>
        </div>
      )}
      <div className="space-y-4">
        <div className={marketing ? 'space-y-2.5' : undefined}>
          <label htmlFor="new-password" className={labelClass}>{copy('fp_new_password', 'Kata Sandi Baru')}</label>
          <PasswordInput {...passwordProps} id="new-password" name="password" disabled={isPending}
            placeholder={copy('reset_min_placeholder', `Min. ${minPassword} karakter`, { min: minPassword })} />
        </div>
        <div className={marketing ? 'space-y-2.5' : undefined}>
          <label htmlFor="confirm-new-password" className={labelClass}>{copy('fp_confirm_password', 'Konfirmasi Kata Sandi Baru')}</label>
          <PasswordInput {...passwordProps} id="confirm-new-password" name="confirmPassword" disabled={isPending}
            placeholder={copy('reset_confirm_placeholder', 'Ketik ulang kata sandi')} />
        </div>
      </div>
      <Button type="submit" variant={marketing ? 'default' : 'orange'} className={buttonClass} disabled={isPending}>
        {isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden /> {copy('reset_saving', 'Menyimpan...')}</> : (invitation ? 'Simpan Kata Sandi' : copy('fp_submit', 'Perbarui Kata Sandi'))}
      </Button>
    </form>
  )
}

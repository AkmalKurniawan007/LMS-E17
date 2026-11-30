'use server'

import { createClient } from '@/utils/supabase/server'
import { isLmsProfileReceiptValid, resolveLmsPostLoginDestination } from '@/lib/lms-auth-redirect'
import { isSignInReceiptValid } from '@/lib/marketing-auth-flow'
import { isEmailNotConfirmedError } from '@/lib/marketing-otp'

export async function login(prevState: any, formData: FormData) {
  const rawEmail = formData.get('email')
  const rawPassword = formData.get('password')
  const email = typeof rawEmail === 'string' ? rawEmail.trim() : ''
  const password = typeof rawPassword === 'string' ? rawPassword : ''
  const rememberMe = formData.get('remember-me') === 'on'
  const nextValues = formData.getAll('next')
  const rawNext =
    nextValues.length === 1 && typeof nextValues[0] === 'string' ? nextValues[0] : null

  if (!email || !password) {
    return { error: 'Email dan password wajib diisi.', success: false, redirectUrl: null }
  }

  // Jika Ingat Saya dicentang: 8 jam (28800 detik), jika tidak: session cookie (undefined)
  const cookieMaxAge = rememberMe ? 8 * 60 * 60 : undefined
  const supabase = await createClient(cookieMaxAge)

  const signInRes = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if (!isSignInReceiptValid(signInRes)) {
    const error = isEmailNotConfirmedError(signInRes?.error)
      ? 'Email belum diverifikasi. Selesaikan verifikasi di halaman login pembeli.'
      : 'Email atau password salah.'
    return { error, success: false, redirectUrl: null }
  }

  const userId = signInRes.data.user.id
  const profile = await supabase.from('users').select('id, role').eq('id', userId).single()
  if (!isLmsProfileReceiptValid(profile, userId)) {
    return { error: 'Tidak dapat menemukan profil pengguna.', success: false, redirectUrl: null }
  }

  const redirectUrl = resolveLmsPostLoginDestination(profile.data.role, rawNext)
  return { success: true, redirectUrl, error: null }
}

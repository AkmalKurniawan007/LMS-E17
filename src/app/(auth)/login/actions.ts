'use server'

import { createClient } from '@/utils/supabase/server'
import { resolveLmsPostLoginDestination } from '@/lib/lms-auth-redirect'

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

  if (!signInRes || signInRes.error !== null || !signInRes.data?.user?.id) {
    return { error: 'Email atau password salah.', success: false, redirectUrl: null }
  }

  const { data: userData, error: userError } = await supabase
    .from('users')
    .select('role')
    .eq('id', signInRes.data.user.id)
    .single()

  if (userError !== null || !userData || !('role' in userData)) {
    console.error('Supabase User Error:', userError?.message || 'Data not found')
    return { error: 'Tidak dapat menemukan profil pengguna.', success: false, redirectUrl: null }
  }

  const redirectUrl = resolveLmsPostLoginDestination(userData.role, rawNext)
  return { success: true, redirectUrl, error: null }
}

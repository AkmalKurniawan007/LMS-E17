/**
 * src/lib/marketing-signup-lead.server.ts
 * Records a new marketing account as a CRM lead (source 'web_register') only after
 * Supabase Auth reports the email as confirmed. Best effort: never throws, never
 * blocks sign-in. Duplicate emails are already leads and count as success.
 */
import 'server-only'
import { createClient } from '@/utils/supabase/server'

/** Only accounts created recently count as new registrants (not old LMS students). */
const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000
const CONTROL_OR_MARKUP = /[\x00-\x1f\x7f<>]/g

type LeadClient = { auth: { getUser: () => Promise<any> }; from: (table: string) => any }

export type SignupLeadResult = { ok: true; recorded: boolean } | { ok: false }

function leadName(meta: unknown, email: string): string {
  const m = meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {}
  const raw = typeof m.full_name === 'string' ? m.full_name : typeof m.name === 'string' ? m.name : ''
  const clean = raw.replace(CONTROL_OR_MARKUP, '').replace(/\s+/g, ' ').trim().slice(0, 100)
  return clean.length >= 2 ? clean : email.split('@')[0].slice(0, 100)
}

export async function recordVerifiedSignupLead(client?: LeadClient, now: number = Date.now()): Promise<SignupLeadResult> {
  try {
    const supabase: LeadClient = client ?? ((await createClient()) as unknown as LeadClient)
    const res = await supabase.auth.getUser()
    const user = res?.data?.user
    if (res?.error || !user || typeof user.id !== 'string') return { ok: false }

    const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : ''
    if (!email || email.length > 254 || !user.email_confirmed_at) return { ok: false }

    const createdAt = Date.parse(String(user.created_at ?? ''))
    if (!Number.isFinite(createdAt) || now - createdAt > NEW_ACCOUNT_WINDOW_MS) return { ok: true, recorded: false }

    const { error } = await supabase
      .from('marketing_leads')
      .insert({ full_name: leadName(user.user_metadata, email), email, source: 'web_register' })
    if (!error) return { ok: true, recorded: true }
    if (error.code === '23505') return { ok: true, recorded: false }
    return { ok: false }
  } catch {
    return { ok: false }
  }
}

import 'server-only'

import { createAdminClient } from '@/utils/supabase/admin'
import { sendEmail } from '@/lib/email-service'

// E-mail "pembayaran diterima" untuk admin dan pembeli.
// Dipanggil dari webhook Midtrans setelah balasan 200, hanya saat pembayaran baru pertama kali tercatat.
// Best effort: tidak pernah melempar error dan tidak memengaruhi webhook. Tanpa retry (keputusan Mal, 26 Nov 2026).

type OrderRow = {
  id: string
  user_id: string | null
  program_name: string | null
  tier_label: string | null
  tier_type: string | null
  order_kind: string | null
  amount: number | string | null
}

type MailClient = {
  from: (table: string) => any
  auth: { admin: { getUserById: (id: string) => Promise<{ data: { user: { email?: string | null } | null } | null; error: unknown }> } }
}

export type PaymentEmailDeps = {
  client?: MailClient
  send?: typeof sendEmail
  env?: Record<string, string | undefined>
  now?: () => Date
}

export type PaymentEmailResult = { admin: 'sent' | 'skipped' | 'failed'; buyer: 'sent' | 'skipped' | 'failed' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

function clean(value: unknown, max = 120): string {
  if (typeof value !== 'string') return ''
  const line = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
  return line.length <= max ? line : line.slice(0, max - 1).trimEnd() + '…'
}

export function formatRupiah(amount: unknown): string {
  const value = typeof amount === 'string' && /^[0-9]{1,15}$/.test(amount) ? Number(amount) : amount
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return '-'
  return 'Rp' + String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function formatWib(date: Date): string {
  const d = new Date(date.getTime() + 7 * 3600000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} WIB`
}

export function adminRecipients(env: Record<string, string | undefined>): string[] {
  return Array.from(new Set((env.ADMIN_PAYMENT_EMAILS ?? '').split(',').map(v => v.trim()).filter(v => EMAIL.test(v)))).slice(0, 10)
}

function siteUrl(env: Record<string, string | undefined>): string {
  const raw = env.NEXT_PUBLIC_SITE_URL || env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'
  return raw.replace(/\/+$/, '')
}

function layout(title: string, rows: [string, string][], intro: string, cta: { label: string; url: string } | null): string {
  const body = rows.map(([k, v]) => `<tr><td style="padding:6px 0;color:#64748b">${escapeHtml(k)}</td><td style="padding:6px 0;text-align:right;font-weight:600">${escapeHtml(v)}</td></tr>`).join('')
  const button = cta ? `<p style="margin:24px 0 0"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">${escapeHtml(cta.label)}</a></p>` : ''
  return `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1e293b">
<div style="max-width:560px;margin:24px auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:13px;color:#64748b">E17 Course</p>
<h1 style="margin:0 0 12px;font-size:20px">${escapeHtml(title)}</h1>
<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(intro)}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #e2e8f0">${body}</table>
${button}
</div></body></html>`
}

function textVersion(title: string, rows: [string, string][], intro: string, cta: { label: string; url: string } | null): string {
  return [title, '', intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), ...(cta ? ['', `${cta.label}: ${cta.url}`] : [])].join('\n')
}

export function buildPaymentEmails(order: OrderRow, paidAt: Date, env: Record<string, string | undefined>) {
  const program = clean(order.program_name) || 'Program E17 Course'
  const tier = clean(order.tier_label) || clean(order.tier_type) || '-'
  const amount = formatRupiah(order.amount)
  const when = formatWib(paidAt)
  const ref = order.id.slice(0, 8).toUpperCase()
  const isBundle = order.order_kind === 'bundle'
  const rows: [string, string][] = [['Program', program], ['Paket', tier], ['Nominal', amount], ['Waktu', when], ['Kode order', ref]]
  const site = siteUrl(env)
  const sandbox = env.MIDTRANS_IS_PRODUCTION !== 'true'
  const tag = sandbox ? '[SANDBOX] ' : ''

  const adminTitle = 'Pembayaran baru masuk'
  const adminIntro = `Pembayaran Midtrans untuk ${program} sudah diterima dan tercatat lunas.` +
    (isBundle ? ' Order ini paket bundle: tempatkan pembeli ke batch kelas.' : '') +
    (sandbox ? ' (Transaksi uji sandbox, bukan uang sungguhan.)' : '')
  const adminCta = { label: 'Buka daftar order', url: `${site}/admin/marketing/orders` }

  const buyerTitle = 'Pembayaran kamu sudah kami terima'
  const buyerIntro = `Terima kasih! Pembayaran untuk ${program} sudah berhasil.` +
    (isBundle ? ' Admin akan segera menempatkan kamu ke batch kelas, dan kamu akan mendapat kabar berikutnya.' : ' Materi sudah bisa kamu akses sekarang.')
  const buyerCta = { label: 'Lihat Kelas Saya', url: `${site}/pembeli/kelas-saya` }

  return {
    admin: { subject: `${tag}Pembayaran masuk ${amount} - ${program}`, html: layout(adminTitle, rows, adminIntro, adminCta), text: textVersion(adminTitle, rows, adminIntro, adminCta) },
    buyer: { subject: `${tag}Pembayaran diterima - ${program}`, html: layout(buyerTitle, rows, buyerIntro, buyerCta), text: textVersion(buyerTitle, rows, buyerIntro, buyerCta) },
  }
}

export async function sendPaymentPaidEmails(orderId: unknown, deps: PaymentEmailDeps = {}): Promise<PaymentEmailResult> {
  const result: PaymentEmailResult = { admin: 'skipped', buyer: 'skipped' }
  try {
    if (typeof orderId !== 'string' || !UUID.test(orderId)) return result
    const env = deps.env ?? process.env
    const send = deps.send ?? sendEmail
    const client = deps.client ?? (createAdminClient() as unknown as MailClient)
    const { data: order, error } = await client.from('checkout_orders')
      .select('id,user_id,program_name,tier_label,tier_type,order_kind,amount,status')
      .eq('id', orderId).maybeSingle()
    if (error || !order || order.id !== orderId || order.status !== 'paid') return result
    const mails = buildPaymentEmails(order as OrderRow, (deps.now ?? (() => new Date()))(), env)

    const admins = adminRecipients(env)
    if (admins.length > 0) {
      try { result.admin = (await send({ to: admins, ...mails.admin })).success ? 'sent' : 'failed' } catch { result.admin = 'failed' }
    }

    if (typeof order.user_id === 'string' && UUID.test(order.user_id)) {
      let buyerEmail: string | null = null
      try {
        const { data } = await client.auth.admin.getUserById(order.user_id)
        const email = data?.user?.email
        buyerEmail = typeof email === 'string' && EMAIL.test(email) ? email : null
      } catch { buyerEmail = null }
      if (buyerEmail) {
        try { result.buyer = (await send({ to: buyerEmail, ...mails.buyer })).success ? 'sent' : 'failed' } catch { result.buyer = 'failed' }
      }
    }
  } catch { /* never throws */ }
  try { console.info(`PAYMENT_EMAIL admin=${result.admin} buyer=${result.buyer}`) } catch { /* ignore */ }
  return result
}

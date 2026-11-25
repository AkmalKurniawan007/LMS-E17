import { NextRequest, NextResponse } from 'next/server'
import { drainAdminPaymentWhatsapp } from '@/lib/notifications/admin-payment-whatsapp.server'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'

export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  return handleCronTrigger(request)
}
export async function POST(request: NextRequest) {
  return handleCronTrigger(request)
}

async function handleCronTrigger(request: NextRequest) {
  try {
    const url = new URL(request.url)
    const cronSecret = process.env.CRON_SECRET
    // Same authority model as daily-class-reminder: CRON_SECRET bearer (or legacy query), else admin same-origin POST.
    // x-vercel-cron is caller-controlled and NEVER establishes authority.
    const trustedCron = Boolean(cronSecret && (
      request.headers.get('authorization') === `Bearer ${cronSecret}` || url.searchParams.get('secret') === cronSecret
    ))
    if (!trustedCron) {
      const auth = await verifyMarketingAdmin()
      if (!auth.ok) return NextResponse.json({ error: 'Unauthorized: Otorisasi admin atau cron diperlukan.' }, { status: auth.status })
      // Cookie-based admin calls must not turn a cross-site GET/link into WhatsApp sends.
      if (request.method !== 'POST' || request.headers.get('origin') !== url.origin) {
        return NextResponse.json({ error: 'Pemanggilan admin memerlukan POST dari origin yang sama.' }, { status: 403 })
      }
    }
    const { claimed, sent, failed } = await drainAdminPaymentWhatsapp()
    return NextResponse.json({ message: 'Eksekusi notifikasi WhatsApp admin selesai.', data: { claimed, sent, failed }, executedAt: new Date().toISOString() })
  } catch {
    console.error('[API CRON ADMIN WA] exception')
    return NextResponse.json({ error: 'Terjadi kesalahan pada cron notifikasi WhatsApp admin.' }, { status: 500 })
  }
}

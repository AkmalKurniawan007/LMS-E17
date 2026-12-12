import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { sendDailyClassReminders, isReminderOptions } from '@/lib/class-reminders.server'
import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'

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
    const authorization = request.headers.get('authorization')
    let trustedCron = false
    if (cronSecret && !/\s/.test(cronSecret) && authorization) {
      const expected = Buffer.from(`Bearer ${cronSecret}`)
      const received = Buffer.from(authorization)
      trustedCron = expected.length === received.length && timingSafeEqual(expected, received)
    }
    if (!trustedCron) {
      const auth = await verifyMarketingAdmin()
      if (!auth.ok) return NextResponse.json({ error: 'Unauthorized: Otorisasi admin atau cron diperlukan.' }, { status: auth.status })
      // Cookie-based admin calls must not turn a cross-site GET/link into email sends.
      if (request.method !== 'POST' || request.headers.get('origin') !== url.origin) {
        return NextResponse.json({ error: 'Pemanggilan admin memerlukan POST dari origin yang sama.' }, { status: 403 })
      }
    }
    const force = url.searchParams.get('force')
    const options = { targetDate: url.searchParams.get('date') ?? undefined, forceResend: force === 'true' }
    if ((force !== null && force !== 'true' && force !== 'false') || !isReminderOptions(options)) {
      return NextResponse.json({ error: 'Parameter pengingat tidak valid.' }, { status: 400 })
    }
    // Internal server-only worker: cron must not depend on a browser admin session.
    const result = await sendDailyClassReminders(options)
    return NextResponse.json({ message: 'Eksekusi pengingat kelas harian selesai.', data: result, executedAt: new Date().toISOString() })
  } catch (error) {
    console.error('[API CRON REMINDER] Exception:', error)
    return NextResponse.json({ error: 'Terjadi kesalahan pada cron pengingat kelas.' }, { status: 500 })
  }
}

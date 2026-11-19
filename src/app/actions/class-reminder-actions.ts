'use server'

import { verifyMarketingAdmin } from '@/utils/marketing-admin-auth'
import {
  getTodayWibDateString as today,
  getTodayScheduledClassesWithStatus as readSchedule,
  sendDailyClassReminders as sendReminders,
  type DailyReminderSummary,
  type ReminderOptions,
} from '@/lib/class-reminders.server'

export type { ClassReminderResult, DailyReminderSummary } from '@/lib/class-reminders.server'

// Pure date helper exposes no database or privileged operation.
export async function getTodayWibDateString(): Promise<string> {
  return today()
}

export async function sendDailyClassReminders(options?: ReminderOptions): Promise<DailyReminderSummary> {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { success: false, targetDate: '', totalSessions: 0, totalEmailsSent: 0, results: [], error: auth.error }
  return sendReminders(options)
}

export async function getTodayScheduledClassesWithStatus() {
  const auth = await verifyMarketingAdmin()
  if (!auth.ok) return { targetDate: '', sessions: [], error: auth.error }
  return readSchedule()
}

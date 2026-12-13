import { getAppSettings } from '@/lib/app-settings.server'
import { AcademicSettingsContext } from '@/lib/academic-settings-context'
import { resolveBatchTimezone } from '@/lib/session-schedule-window'

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const { lateGraceHours, maxQuizRetries, timezone } = await getAppSettings()
  const batchTimezone = resolveBatchTimezone(timezone)?.label ?? 'WIB'
  return (
    <AcademicSettingsContext value={{ lateGraceHours, maxQuizRetries, batchTimezone }}>
      {children}
    </AcademicSettingsContext>
  )
}

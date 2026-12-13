'use client'

import { createContext, useContext } from 'react'
import type { BatchTimezone } from '@/lib/session-schedule-window'

type AcademicSettings = {
  lateGraceHours: number
  maxQuizRetries: number
  batchTimezone: BatchTimezone['label']
}

export const AcademicSettingsContext = createContext<AcademicSettings | null>(null)

export function useAcademicSettings() {
  const settings = useContext(AcademicSettingsContext)
  if (!settings) throw new Error('Pengaturan akademik tidak tersedia.')
  return settings
}

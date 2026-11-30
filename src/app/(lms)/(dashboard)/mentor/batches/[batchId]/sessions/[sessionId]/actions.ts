'use server'

import { startSessionCore, type StartSessionResult } from '@/lib/session-start.server'

export async function startSession(batchId: string, sessionId: string): Promise<StartSessionResult> {
  return startSessionCore(batchId, sessionId, new Date())
}

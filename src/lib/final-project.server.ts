import 'server-only'
import { requireCapability } from './access-tier.server'
import { canSubmitFinalProject, FINAL_PROJECT_PACKAGE_ONLY } from './mentoring-package'

export async function requireFinalProjectEnrollment(userId: string, batchId: string | null | undefined) {
  if (batchId) {
    const access = await requireCapability(userId, batchId, 'bnsp_exam').catch(() => null)
    if (access?.enrollmentId && canSubmitFinalProject(access.tier)) return access.enrollmentId
  }
  throw new Error(FINAL_PROJECT_PACKAGE_ONLY)
}

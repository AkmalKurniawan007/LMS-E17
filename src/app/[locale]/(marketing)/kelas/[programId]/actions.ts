'use server'

import {
  getAuthorizedLearnerLessonVideo,
  getMarketingLearnerSyllabus,
  type AuthorizePlaybackParams,
  type LearnerServerActionResult,
  type AuthorizedLearnerVideoDTO,
} from '@/lib/marketing-learning.server'

// Safe metadata DTO only; the helper authenticates every request.
export async function fetchLearnerSyllabusAction(programId: string) {
  return getMarketingLearnerSyllabus(programId)
}

/**
 * Server Action invoked by learner player when navigating to an unlocked lesson.
 * Enforces strict server authorization before providing the private video URL.
 * Never leaks private video URLs in bulk to the client.
 */
export async function fetchAuthorizedVideoAction(
  params: {
    programId: string
    lessonId: string
    moduleId?: string | null
    type?: 'modular' | 'legacy'
  }
): Promise<LearnerServerActionResult<AuthorizedLearnerVideoDTO>> {
  return getAuthorizedLearnerLessonVideo({
    programIdentifier: params.programId,
    lessonId: params.lessonId,
    moduleId: params.moduleId,
    type: params.type,
  })
}

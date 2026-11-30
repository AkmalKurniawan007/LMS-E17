'use server'

import { listOwnedVideoPrograms } from '@/lib/marketing-learning.server'

// Only programs the signed-in user owns (or owned) are returned; metadata only, never a video URL.
// The helper authenticates the session itself and ignores any client-supplied identity.
export async function fetchOwnedVideoProgramsAction() {
  return listOwnedVideoPrograms()
}

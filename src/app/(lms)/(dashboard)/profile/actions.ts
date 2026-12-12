'use server'

import { createClient } from '@/utils/supabase/server'
import { requestPasswordRecovery } from '@/lib/password-recovery.server'

export async function resetProfilePassword() {
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user?.email) return 'request_unavailable'

  const result = await requestPasswordRecovery(user.email, { context: 'lms', locale: 'id' })
  return result.status
}

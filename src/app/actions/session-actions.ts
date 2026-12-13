'use server';

import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { getAppSettings } from '@/lib/app-settings.server';
import {
  SESSION_ACTIVITY_COOKIE_NAME,
  SESSION_ACTIVITY_MAX_AGE,
  idleSessionId,
  sessionActivityTime,
  isSessionIdleExpired,
} from '@/lib/session-idle';

/**
 * Memperbarui timestamp aktivitas sesi di server cookie (httpOnly).
 * Jika sesi sudah kedaluwarsa, otomatis signOut.
 */
export async function touchSession(expectedSessionId: string): Promise<{ success: boolean; expired?: boolean; timestamp?: number; idleTimeoutMinutes?: number }> {
  try {
    const supabase = await createClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return { success: false };
    const sessionId = idleSessionId((await supabase.auth.getSession()).data.session);
    if (!sessionId || sessionId !== expectedSessionId) {
      return { success: false };
    }

    const cookieStore = await cookies();
    const { idleTimeoutMinutes } = await getAppSettings();
    const lastActivityStr = cookieStore.get(SESSION_ACTIVITY_COOKIE_NAME)?.value;
    const now = Date.now();

    if (lastActivityStr) {
      const lastActivity = sessionActivityTime(lastActivityStr, sessionId);
      if (isSessionIdleExpired(lastActivity, now, idleTimeoutMinutes)) {
        await supabase.auth.signOut({ scope: 'local' });
        cookieStore.delete(SESSION_ACTIVITY_COOKIE_NAME);
        return { success: false, expired: true };
      }
    }

    cookieStore.set(SESSION_ACTIVITY_COOKIE_NAME, `${now}.${sessionId}`, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: SESSION_ACTIVITY_MAX_AGE,
    });

    return { success: true, timestamp: now, idleTimeoutMinutes };
  } catch (err) {
    console.error('touchSession error:', err);
    return { success: false };
  }
}

/**
 * Menghapus cookie penanda aktivitas saat user melakukan logout manual.
 */
export async function clearSessionActivity(): Promise<void> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_ACTIVITY_COOKIE_NAME);
  } catch (err) {
    console.error('clearSessionActivity error:', err);
  }
}

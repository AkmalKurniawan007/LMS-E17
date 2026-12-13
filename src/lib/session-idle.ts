/**
 * Konfigurasi dan helper untuk sesi idle (inactivity timeout).
 * Bawaan: 12 jam tanpa aktivitas untuk seluruh peran.
 */
export const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;      // 5 menit throttle ping
// Match @supabase/ssr retention: the marker must outlive even a seven-day idle timeout.
export const SESSION_ACTIVITY_MAX_AGE = 400 * 24 * 60 * 60;
export const SESSION_ACTIVITY_COOKIE_NAME = 'e17_last_activity';
export const SESSION_STORAGE_KEY = 'e17_last_activity';
export const SESSION_LOGOUT_EVENT_KEY = 'e17_session_logged_out';

// Namespace only, never an authorization decision. Refresh rotates the token, not session_id.
export function idleSessionId(session: { access_token: string } | null | undefined): string | null {
  if (!session) return null;
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const id = JSON.parse(atob(payload)).session_id;
    return typeof id === 'string' && /^[\w-]{1,128}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function sessionActivityTime(marker: string, sessionId: string | null) {
  const [time, owner] = marker.split('.');
  // Continue enforcing pre-upgrade timestamps until the next authenticated request.
  return owner && sessionId && owner !== sessionId ? null : parseInt(time, 10);
}

/**
 * Memeriksa apakah aktivitas terakhir sudah melewati batas sesi.
 */
export function isSessionIdleExpired(lastActivityTimestamp: number | null | undefined, now: number = Date.now(), idleTimeoutMinutes = 720): boolean {
  if (!lastActivityTimestamp || isNaN(lastActivityTimestamp)) {
    return false;
  }
  return now - lastActivityTimestamp > idleTimeoutMinutes * 60_000;
}

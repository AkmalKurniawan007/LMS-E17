/** UI identity fence only. Fresh authenticated reads remain authority. */
export function initialOwnerContext(invalidate: () => void) {
  let resolved = false;
  let owner: string | null = null;
  let initialSeen = false;
  let initialOwner: string | null = null;
  let invalid = false;
  const drop = () => { if (!invalid) { invalid = true; invalidate(); } };
  return {
    event(event: string, session: { user?: { id?: string } } | null) {
      if (event !== 'INITIAL_SESSION') {
        // Supabase can re-emit the current owner on tab resume or token refresh.
        const resumeEvent = event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED';
        if (resumeEvent && !invalid && resolved && typeof owner === 'string' && owner !== '' &&
            session?.user?.id === owner) return;
        drop(); return;
      }
      const id = session?.user?.id || null;
      if ((initialSeen && initialOwner !== id) || (resolved && owner !== id)) { drop(); return; }
      initialSeen = true; initialOwner = id;
    },
    resolve(id: string | null) {
      resolved = true; owner = id;
      if (initialSeen && initialOwner !== owner) drop();
      return !invalid;
    },
  };
}

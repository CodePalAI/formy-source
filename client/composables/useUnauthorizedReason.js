/**
 * Why the quick sign-in is asking again, for its words: `expired` (the session
 * is over) or `browser_changed` (refused in this tab only, the session kept;
 * see lib/auth/browser-changed.js). Set by the auth flow just before it opens.
 */
export const useUnauthorizedReason = () => useState('auth:unauthorized-reason', () => 'expired')

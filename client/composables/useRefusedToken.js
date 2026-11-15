/**
 * This tab's refusal of the session's token (lib/auth/browser-changed.js): the
 * API refused it for this tab's browser view, so the tab stops sending it and
 * its requests go out without it (a public form still submits), while the
 * shared cookie, and every other tab, keep it. It lifts by itself when the
 * session's token changes (signed in again, or out) and on a reload, and when
 * "ניסיון נוסף" finds the token works here again.
 */
export const useRefusedToken = () => {
  const refused = useState('auth:refused-token', () => null)
  const { token } = useCurrentActor()
  const isRefused = computed(() => Boolean(refused.value) && refused.value === (token.value ?? null))
  return {
    isRefused,
    /** The token this tab sends: none while it refuses the session's. */
    usableToken: computed(() => (isRefused.value ? null : (token.value ?? null))),
    refuse: (value) => { refused.value = value || null },
    lift: () => { refused.value = null },
  }
}

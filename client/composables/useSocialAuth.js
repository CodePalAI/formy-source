/**
 * Social (OAuth) sign-in availability.
 *
 * Previously each surface re-derived this from raw flags, and each got it
 * subtly wrong in the same way: `services.google.auth && !self_hosted`. The
 * hosted deployment runs `self_hosted: true` *with* `allow_public_registration:
 * true` (see api/config/formy.php), so that expression is false in production
 * and the Google button was never rendered — on the login page either, which
 * locked out anyone who had signed up with Google.
 *
 * The two questions are genuinely different, so they are answered separately:
 *
 * - Signing *in* only needs the deployment to hold the provider's credentials.
 *   An existing account must stay reachable even on an instance that has since
 *   closed registration, otherwise closing sign-ups silently locks out the
 *   people who already joined.
 * - Signing *up* additionally needs registration to be open, mirroring
 *   App\Service\Auth\RegistrationPolicy on the API. An invite is its own
 *   permission, so an invited visitor keeps the buttons either way.
 *
 * That asymmetry is stated once, here, for every provider. It was originally
 * written for Google alone and re-deriving it per provider is precisely how it
 * broke the first time.
 */

/**
 * The providers a visitor can sign in with, in the order they are offered.
 *
 * `flag` is the feature-flag path the API publishes once both halves of the
 * credential pair are configured (FeatureFlagsController).
 *
 * Deliberately no icon here. Nuxt Icon builds its client bundle by scanning
 * `.vue` and `.json` files for icon names, so a name that lives in a `.js`
 * module is invisible to it — the glyph then has to be fetched at runtime from
 * `/_nuxt_icon` and visibly pops in on the login page. The marks live as
 * literals in SocialAuthButtons.vue, which is also where presentation belongs.
 */
export const SOCIAL_AUTH_PROVIDERS = [
  { name: 'google', flag: 'services.google.auth' },
  // Published by the API only once the Sign in with Apple credentials are
  // configured; until then the button simply is not offered.
  { name: 'apple', flag: 'services.apple.auth' },
  { name: 'facebook', flag: 'services.facebook.auth' },
]

export function useSocialAuth() {
  const selfHosted = useFeatureFlagRef('self_hosted', false)
  const publicRegistration = useFeatureFlagRef('allow_public_registration', false)

  // Reactive per provider, so `invalidateFlags()` takes effect without a
  // remount — the deploy that configures Facebook should light the button up
  // on the next flag refresh, not on the next hard reload.
  const providers = SOCIAL_AUTH_PROVIDERS.map(provider => ({
    ...provider,
    configured: useFeatureFlagRef(provider.flag, false),
  }))

  const registrationOpen = computed(
    () => !selfHosted.value || publicRegistration.value,
  )

  const configuredProviders = computed(
    () => providers
      .filter(provider => Boolean(provider.configured.value))
      .map(({ name }) => name),
  )

  /**
   * The names of the providers to offer on a given surface.
   *
   * @param {'login'|'register'} mode
   * @param {boolean|import('vue').Ref<boolean>} hasInvite
   */
  const providersFor = (mode = 'login', hasInvite = false) => computed(() => {
    if (mode === 'register' && !registrationOpen.value && !unref(hasInvite)) {
      return []
    }

    return configuredProviders.value
  })

  return {
    registrationOpen,
    configuredProviders,
    providersFor,
  }
}

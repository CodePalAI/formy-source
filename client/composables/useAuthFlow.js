import { useQueryClient } from '@tanstack/vue-query'
import { buildAuthIntention } from '~/lib/auth/template-intent'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

/**
 * Lightweight authentication check that doesn't require Vue Query context
 * Use this when you only need to check if user is authenticated
 */
export const useIsAuthenticated = () => {
  const { isAuthenticated } = useCurrentActor()
  return { isAuthenticated }
}

/**
 * Initialize vendor clients (Amplitude, Crisp) from the current user.
 * Safe to call from middleware or anywhere outside setup context.
 */
export const initServiceClients = (userData) => {
  if (import.meta.server) return
  if (!userData) return
  // Staff inside somebody's account are not that person: handing the identity
  // to Crisp would file the operator's visit (and any unread chat Crisp mails
  // out) under the account holder's own email address.
  if (useAuthStore().isImpersonating) return
  
  useAmplitude().setUser(userData)
  useCrisp().setUser(userData)
}

// header.payload.signature, each base64url; the signature may be empty only
// for an unsigned token, which the API never issues.
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const isJwt = (value) => typeof value === 'string' && value.length <= 8192 && JWT_SHAPE.test(value)

// Shared state for 2FA modal - ensures all instances of useAuthFlow share the same state
const showTwoFactorModal = ref(false)
const pendingAuthToken = ref(null)
const pendingAuthContext = ref(null)

export const useAuthFlow = () => {
  const authStore = useAuthStore()
  const { isLocalActorMode } = useCurrentActor()
  const { logEvent } = useAmplitude()
  const { track: trackMarketingConversion } = useMarketingConversions()
  const router = useRouter()
  const t = useNuxtApp().$i18n.t

  /**
   * Core authentication success handler  
   * Now checks for 2FA requirement before proceeding
   */
  const handleAuthSuccess = async (tokenData, source, isNewUser = false) => {
    // Check if 2FA is required
    if (tokenData?.requires_2fa && tokenData.pending_auth_token) {
      // Store pending auth context and show modal
      pendingAuthToken.value = tokenData.pending_auth_token
      const authIntention = buildAuthIntention(tokenData.auth_intention)
      pendingAuthContext.value = {
        source, isNewUser,
        ...(authIntention ? { authIntention } : {}),
        ...(typeof tokenData.is_invited === 'boolean' ? { isInvited: tokenData.is_invited } : {}),
      }
      showTwoFactorModal.value = true
      return
    }

    // No 2FA required, proceed with normal flow
    await proceedWithAuthSuccess(tokenData, source, isNewUser)
  }

  /**
   * Proceed with authentication after 2FA verification or when 2FA not required
   */
  const proceedWithAuthSuccess = async (tokenData, source, isNewUser = false) => {
    // Only a JWT reaches setToken: storing undefined, or whatever another
    // route answers, would sign the visitor out. Password, OAuth and handoff
    // sign-ins answer a token without the user, so a missing user is not
    // refused here; a caller that expects one checks it itself.
    if (!isJwt(tokenData?.token)) {
      throw new TypeError('The sign-in answer carries no token.')
    }

    // 1. Set token in store
    authStore.setToken(tokenData.token, tokenData.expires_in)

    // 2. Sync user context if user data is provided
    if (tokenData.user) {
      authStore.updateUser(tokenData.user)
      initServiceClients(tokenData.user)
    }

    // 3. Handle AppSumo license feedback (registration-specific)
    if (isNewUser && tokenData.appsumo_license !== undefined) {
      if (tokenData.appsumo_license === false) {
        useAlert().error(t('vendor.appsumo.register.invalid_body'))
      } else if (tokenData.appsumo_license === true) {
        useAlert().success(t('vendor.appsumo.register.activated_body'))
      }
    }

    // 4. Track analytics
    const eventName = isNewUser ? 'register' : 'login'
    logEvent(eventName, { source })
    if (isNewUser) {
      const registrationEvent = tokenData.marketing_event || (tokenData.user?.id
        ? {
            name: 'CompleteRegistration',
            id: `registration:${tokenData.user.id}`,
            data: {
              content_name: 'Formy account',
              status: 'registered',
              registration_method: source || 'unknown',
            },
          }
        : null)
      if (registrationEvent) {
        trackMarketingConversion(registrationEvent)
      }
    }
    
    try {
      // Check if GTM is available before using it
      const gtm = !mcpTelemetryBlocked() && typeof useGtm === 'function' ? useGtm() : null
      if (gtm && typeof gtm.trackEvent === 'function') {
        gtm.trackEvent({
          event: eventName,
          source
        })
      }
    } catch (error) {
      console.error(error)
    }
  }

  /**
   * Handle 2FA error responses consistently
   * Checks if a 422 error is actually a 2FA requirement (not a validation error)
   * @param {Error} error - The error object from the API call
   * @returns {Object|null} - The response data if it's a 2FA requirement, null otherwise
   */
  const handleTwoFactorError = (error) => {
    // Check if this is a 422 response with requires_2fa flag
    if (error.response?.status === 422 && error.response?._data?.requires_2fa) {
      // This is a 2FA requirement, not a validation error
      return error.response._data
    }
    // This is a real error, return null to indicate it should be thrown
    return null
  }

  /**
   * Handle 2FA verification cancellation
   */
  const handleTwoFactorCancel = () => {
    showTwoFactorModal.value = false
    pendingAuthToken.value = null
    pendingAuthContext.value = null
  }

  /**
   * Handle 2FA verification success
   */
  const handleTwoFactorVerified = async (tokenData) => {
    const authContext = pendingAuthContext.value || {
      source: 'credentials',
      isNewUser: false,
    }
    showTwoFactorModal.value = false
    
    // Proceed with auth success using verified token data
    await proceedWithAuthSuccess(
      tokenData,
      authContext.source,
      authContext.isNewUser
    )
    
    // Clear pending context
    pendingAuthToken.value = null
    pendingAuthContext.value = null

    return authContext
  }

  /**
   * Handle manual logout (e.g., from UserDropdown)
   * Clears tokens, cache, and navigates to login page
   */
  const handleManualLogout = async () => {
    // Clear auth store tokens. Must be clearTokens(), not clearToken(): an admin
    // who is impersonating and then logs out normally would otherwise keep the
    // `opnform_admin_token` cookie, leaving `isImpersonating` true. The
    // "Stop impersonation" button stays rendered on the login screen and would
    // hand the admin's own JWT back to whoever clicks it, with no credentials.
    authStore.clearTokens()

    // Clear user data
    authStore.updateUser(null)

    // Drop any remembered deep link. `intended_url` has no expiry, so a
    // destination saved for the session being ended here would otherwise be
    // waiting for whoever signs in next — including a different person on a
    // shared machine.
    useCookie('intended_url').value = null

    // Navigate to login page
    await router.push({ name: 'login' })
  }

  /**
   * Handle token expiry (401 errors)
   * Preserves cache and work state, opens QuickRegister modal
   */
  const handleTokenExpiry = async () => {
    if (isLocalActorMode.value) {
      return
    }

    const appStore = useAppStore()
    
    // Handle admin token expiry by undoing impersonation
    if (authStore.isImpersonating) {
      console.log("Admin token expired, undoing impersonation")
      authStore.stopImpersonating()
      // Drop the impersonated user's cached queries too. Without this the
      // admin is back on their own token but `['user']` / workspace queries
      // still hold the impersonated identity, and the global auth middleware
      // reads that cache and re-applies it as the current user.
      // This runs from a $fetch interceptor, where Vue's injection context is
      // no longer active, so `useQueryClient()` must be re-entered through the
      // app context or its `inject()` would come back empty.
      try {
        useNuxtApp().vueApp.runWithContext(() => useQueryClient().clear())
      } catch { /* vue-query unavailable (e.g. outside the Nuxt app) */ }
      useAlert().error("אסימון המשתמש פג תוקף. התנתקת מחשבון המנהל.")
      await router.push({ name: 'home' })
      return 
    }
    
    // Clear only the token, preserve user data and cache
    authStore.clearToken()
    useRefusedToken().lift()
    
    // Set unauthorized error state and open quick login modal
    useUnauthorizedReason().value = 'expired'
    appStore.isUnauthorizedError = true
    appStore.quickLoginModal = true
  }

  /**
   * A request refused because this tab's browser view changed (the API's 401
   * `invalid_origin_user_agent`, lib/auth/browser-changed.js). The session is
   * kept: the token, the user and the cache stay, so other tabs go on, and so
   * does this one once it is back in its view. With the token the API refused
   * (`refusedToken`), this tab stops sending it (composables/useRefusedToken.js).
   * This tab asks to sign in again, or to switch back and try again.
   */
  const handleBrowserChanged = async (refusedToken = null) => {
    if (isLocalActorMode.value) {
      return
    }

    if (refusedToken) useRefusedToken().refuse(refusedToken)
    const appStore = useAppStore()
    useUnauthorizedReason().value = 'browser_changed'
    appStore.isUnauthorizedError = true
    appStore.quickLoginModal = true
  }

  return {
    // Auth flow functions
    handleAuthSuccess,
    
    // Distinct logout methods
    handleManualLogout,
    handleTokenExpiry,
    handleBrowserChanged,
    
    // 2FA modal state and handlers
    showTwoFactorModal,
    pendingAuthToken,
    handleTwoFactorVerified,
    handleTwoFactorCancel,
    handleTwoFactorError,
  }
} 

<template>
  <div>
    <div 
      v-if="shouldShowOneTap"
      id="g_id_onload"
      :data-client_id="googleClientId"
      :data-context="context"
      :data-cancel_on_tap_outside="false"
      data-use_fedcm_for_prompt="false"
    />
  </div>
</template>

<script setup>
import { readableServerMessage } from '~/lib/server-message.js'
import { buildAuthIntention, parseAuthIntention } from '~/lib/auth/template-intent'
import { signupRefForRequest } from '~/lib/auth/credited-ref'
import { detectInAppBrowser } from '~/lib/auth/in-app-browser'
const { context = 'signin', isQuick = false, promptParentId = null } = defineProps({
  context: {
    type: String,
    default: 'signin'
  },
  isQuick: {
    type: Boolean,
    default: false,
  },
  // Where the prompt docks on desktop. The auth pages anchor it under their
  // header so Google's card never covers the logo or the sign-in switch; the
  // mobile prompt is Google's own bottom sheet and ignores this.
  promptParentId: {
    type: String,
    default: null,
  },
})

// Use a global state to track script loading status
const scriptLoaded = useState('google-one-tap-script-loaded', () => false)

const { data: user } = useAuth().user()
const { widgetCallback } = useOAuth()
const widgetCallbackMutation = widgetCallback()
const oneTapInitialized = ref(false)
const googleClientId = useFeatureFlagRef('services.google.client_id')
const authFlow = useAuthFlow()
const { showTwoFactorModal, handleTwoFactorError } = authFlow
const route = useRoute()
const { providersFor } = useSocialAuth()
const hasInvite = computed(() => (
  typeof route.query.invite_token === 'string' && route.query.invite_token.length > 0
))
// One Tap is Google's own widget, so it asks the shared availability rules
// specifically about Google rather than about "any social provider": a
// deployment that has configured Facebook and not Google must not render it.
const googleSignIn = providersFor('login')
const googleSignUp = providersFor('register', hasInvite)
const { navigateAfterAuth } = usePostAuthNavigation()

// Only show One Tap if Google auth is enabled and user is not authenticated.
// In the `signup` context it additionally needs registration to be open or a
// real invite token. This deliberately matches the explicit Google button and
// the API's RegistrationPolicy; otherwise an invited user on a closed instance
// can click Google but cannot use the One Tap prompt on the same page.
const shouldShowOneTap = computed(() => {
  if (user.value || isQuick || !googleClientId.value || !scriptLoaded.value) return false

  const available = context === 'signup' ? googleSignUp.value : googleSignIn.value

  return available.includes('google')
})

// Google does not run One Tap inside an app's webview, and the GSI client
// would load ~250KB there (script, iframe and fonts) to show nothing.
const embeddedBrowser = import.meta.client && detectInAppBrowser(navigator.userAgent).embedded

const loadGoogleScript = () => {
  if (embeddedBrowser) return
  if (!googleClientId.value || scriptLoaded.value) {
    if (scriptLoaded.value) {
      initializeOneTap()
    }
    return
  }

  // Use a global promise to ensure the script is only loaded once
  if (!window._googleOneTapLoadPromise) {
    window._googleOneTapLoadPromise = new Promise((resolve, reject) => {
      // Double-check if script was added by another instance
      const existingScript = document.getElementById('google-one-tap-script')
      if (existingScript && window.google?.accounts?.id) {
        return resolve()
      }

      const script = document.createElement('script')
      script.src = 'https://accounts.google.com/gsi/client'
      script.id = 'google-one-tap-script'
      script.async = true
      script.defer = true
      document.head.appendChild(script)
      
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('Failed to load Google One Tap script'))
    })
  }
  
  window._googleOneTapLoadPromise.then(() => {
    if (window.google?.accounts?.id) {
      scriptLoaded.value = true
      initializeOneTap()
    } else {
      console.error('Google One Tap script loaded but API not available.')
    }
  }).catch((error) => {
    console.error(error)
  })
}

const initializeOneTap = () => {
  if (!window.google?.accounts?.id || !shouldShowOneTap.value || oneTapInitialized.value) return

  oneTapInitialized.value = true

  try {
    // Docked only where the dock is actually laid out (the desktop desk); on
    // a phone it is display:none, and Google's own bottom sheet is right.
    const promptParent = promptParentId ? document.getElementById(promptParentId) : null
    const docked = Boolean(promptParent && promptParent.getClientRects().length > 0)
    window.google.accounts.id.initialize({
      client_id: googleClientId.value,
      callback: handleCredentialResponse,
      cancel_on_tap_outside: false,
      use_fedcm_for_prompt: false, // Temporarily disabled for testing
      auto_select: false,
      ux_mode: 'popup',
      ...(docked ? { prompt_parent_id: promptParentId } : {}),
    })

    // Show the One Tap prompt - FedCM compliant (no status checking)
    window.google.accounts.id.prompt()
  } catch (error) {
    console.error('Google One Tap initialization failed:', error)
    
    // Reset the flag so we can try again later
    oneTapInitialized.value = false
  }
}

const handleAuthenticationResponse = async (response, { isInvited = false, intention = null } = {}) => {
  try {
    // Handle authentication flow (user was not logged in)
    // handleAuthSuccess will check for requires_2fa and show modal if needed
    await authFlow.handleAuthSuccess(response, 'google_one_tap', response.new_user)
    
    // If 2FA modal is shown, don't redirect yet (handled in handleTwoFactorVerifiedAndRedirect)
    if (showTwoFactorModal.value) {
      return
    }
    
    // Only proceed with redirect if we have a token (2FA not required)
    if (!response.token) {
      return
    }
    
    const isNewUser = Boolean(response.new_user)
    await navigateAfterAuth({ isNewUser, isInvited, ...parseAuthIntention(intention) })
    // A new account is greeted by the creation screen it lands on.
    if (isNewUser && !isInvited) return
    useAlert().success(isNewUser
      ? 'נרשמתם בהצלחה עם חשבון Google. ברוכים הבאים ל-Formy.'
      : 'התחברתם בהצלחה עם חשבון Google.')
  } catch (error) {
    console.error('Google One Tap auth flow error:', error)
    useAlert().error('האימות עם Google נכשל.')
  }
}



const handleCredentialResponse = (response) => {
  if (!response.credential) {
    console.error('Google One Tap: No credential in response')
    useAlert().error('האימות עם Google One Tap נכשל.')
    return
  }

  // Get invite token from URL params if present
  const inviteToken = route.query.invite_token

  const requestData = { 
    credential: response.credential,
    intent: 'auth',
    intention: buildAuthIntention(route.fullPath),
    signup_ref: signupRefForRequest(route.query.ref),
    acquisition: useAttribution().getPayload()
  }

  // Add invite token if present
  if (inviteToken) {
    requestData.invite_token = inviteToken
  }

  // Send JWT to backend widget callback
  widgetCallbackMutation.mutateAsync({
    service: 'google_one_tap',
    data: requestData
  }).then((response) => {
    // Handle both authentication and integration responses
    if (response.token || (response.requires_2fa && response.pending_auth_token)) {
      // Authentication flow - user was not logged in
      // handleAuthSuccess will check for requires_2fa and show modal if needed
      handleAuthenticationResponse(response, { isInvited: Boolean(inviteToken), intention: requestData.intention })
    } else {
      useAlert().error('האימות עם Google One Tap נכשל.')
    }
  }).catch((error) => {
    // Handle 422 responses that indicate 2FA is required (not validation errors)
    const twoFactorResponse = handleTwoFactorError(error)
    if (twoFactorResponse) {
      handleAuthenticationResponse(twoFactorResponse, { isInvited: Boolean(inviteToken), intention: requestData.intention })
    } else {
      console.error('Google One Tap authentication error:', error)
      useAlert().error(readableServerMessage(error) || 'האימות עם Google One Tap נכשל.')
    }
  })
}

// The GSI client is fetched once the page is idle, after the form is
// interactive, so ~250KB of Google script, iframe and fonts never competes
// with the first paint or hydration on a phone.
let cancelIdleLoad = null
onMounted(() => {
  if (!import.meta.client) return
  // Already on the page (a client-side hop from /login to /register): no
  // network to defer, so the prompt is set up straight away.
  if (window.google?.accounts?.id) {
    loadGoogleScript()
    return
  }
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(() => loadGoogleScript(), { timeout: 3000 })
    cancelIdleLoad = () => window.cancelIdleCallback(handle)
  } else {
    const handle = window.setTimeout(loadGoogleScript, 1200)
    cancelIdleLoad = () => window.clearTimeout(handle)
  }
})

// Watch for changes in shouldShowOneTap to re-initialize
watch(shouldShowOneTap, (newVal) => {
  if (newVal && scriptLoaded.value) {
    nextTick(() => {
      initializeOneTap()
    })
  }
})

// Watch for user changes to reset One Tap
watch(user, (newUser) => {
  if (newUser) {
    // User logged in, reset One Tap flag
    oneTapInitialized.value = false
  }
})

// Cleanup on unmount
onUnmounted(() => {
  cancelIdleLoad?.()
  if (window.google?.accounts?.id) {
    window.google.accounts.id.cancel()
  }
  oneTapInitialized.value = false
})
</script> 
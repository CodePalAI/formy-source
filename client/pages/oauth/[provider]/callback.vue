<template>
  <AuthEntryScaffold
    mode="login"
    :title="t('oauth.callback.title')"
    :subtitle="t('oauth.callback.subtitle')"
  >
    <TwoFactorVerificationModal
      v-if="pendingAuthToken"
      :show="showTwoFactorModal"
      :pending-auth-token="pendingAuthToken"
      @verified="handleTwoFactorVerifiedAndRedirect"
      @cancel="handleTwoFactorCancel"
    />

    <div
      v-if="loading || showTwoFactorModal"
      class="flex items-center gap-3 rounded-xl border border-ink-200 bg-ink-50 p-4"
      role="status"
      aria-live="polite"
    >
      <Loader class="h-5 w-5 flex-shrink-0 text-brand-600" />
      <div>
        <h2 class="font-semibold text-ink-950">
          {{ showTwoFactorModal ? t('oauth.callback.verifying_code') : t('oauth.callback.please_wait') }}
        </h2>
        <p class="mt-1 text-sm text-ink-600">{{ t('oauth.callback.wait') }}</p>
      </div>
    </div>
    <div v-else class="space-y-3">
      <UAlert
        class="rounded-lg"
        color="error"
        variant="subtle"
        icon="i-heroicons-exclamation-triangle"
        :title="t('oauth.callback.login_failed')"
        :description="callbackError || t('oauth.callback.unavailable')"
      />
      <UButton
        class="min-h-12 rounded-lg"
        block
        color="neutral"
        variant="outline"
        :to="{ name: 'login' }"
        :label="t('oauth.callback.back_to_login')"
      />
    </div>
  </AuthEntryScaffold>
</template>

<script setup>
import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import { WindowMessageTypes } from "~/composables/useWindowMessage"
import { usePostAuthNavigation } from "~/composables/usePostAuthNavigation"
import { safeIntention } from "~/lib/oauth/intention"
import { buildAuthIntention, parseAuthIntention } from "~/lib/auth/template-intent"
import { authApi } from "~/api/auth"

const { t } = useI18n()

const router = useRouter()
const route = useRoute()
const loading = ref(true)
const callbackError = ref('')
const isInviteAuth = ref(false)
const authIntention = ref(null)
const authFlow = useAuthFlow()
const { showTwoFactorModal, pendingAuthToken, handleTwoFactorVerified, handleTwoFactorCancel: handleTwoFactorCancelFromFlow, handleTwoFactorError } = authFlow
const { navigateAfterAuth } = usePostAuthNavigation()

const loginMessage = useWindowMessage(WindowMessageTypes.LOGIN_COMPLETE)
const providerMessage = useWindowMessage(WindowMessageTypes.OAUTH_PROVIDER_CONNECTED)

definePageMeta({ layout: 'empty' })
useOpnSeoMeta({
  title: t('oauth.callback.title'),
  noindex: true,
})

const finishAuthentication = ({ isNewUser = false, isInvited = false, source = 'oauth' } = {}) => {
  const finishLocally = () => navigateAfterAuth({ ...parseAuthIntention(authIntention.value), isNewUser, isInvited }).then(() => {
    // A new account is greeted by the creation screen it lands on; a toast
    // over that greeting said it twice.
    if (isNewUser && !isInvited) return
    useAlert().success(isNewUser
      ? t('oauth.callback.signup_success')
      : t('auth.callback.signed_in'))
  })
  if (window.opener && !window.opener.closed) {
    const authPayload = {
      isNewUser, isInvited, source,
      ...(authIntention.value ? { authIntention: authIntention.value } : {}),
    }

    return Promise.all([
      loginMessage.send(window.opener, {
        payload: authPayload,
        waitForAcknowledgment: true,
        timeout: 500,
      }),
      providerMessage.send(window.opener, {
        useMessageChannel: false,
        waitForAcknowledgment: false,
      }),
    ]).then(([acknowledged]) => {
      if (!acknowledged) return finishLocally()
      loading.value = false
      window.close()
    })
  }

  return finishLocally()
}

// A provider that came back with an error and no code (Apple's form-post
// bridge forwards `?error=`): say what happened instead of posting a code
// that is not there and reporting a generic failure.
const PROVIDER_ERROR_KEYS = {
  user_cancelled_authorize: 'auth.callback.cancelled',
  access_denied: 'auth.callback.cancelled',
  invalid_state: 'auth.callback.auth_timed_out',
}

const handleCallback = async () => {
  const provider = route.params.provider

  if (typeof route.query.error === 'string' && !route.query.code) {
    callbackError.value = t(PROVIDER_ERROR_KEYS[route.query.error] || 'auth.callback.auth_failed')
    loading.value = false
    return
  }
  
  try {
    let payloadData = {
      code: route.query.code
    }
    
    // Get state token from URL query parameters (OAuth provider includes it)
    if (route.query.state) {
      payloadData.state = route.query.state
    }
    
    // Call the OAuth callback endpoint directly to get the raw response
    let response
    try {
      response = await authApi.oauth.callback(provider, payloadData)
    } catch (error) {
      // Handle 422 responses that indicate 2FA is required (not validation errors)
      const twoFactorResponse = handleTwoFactorError(error)
      if (twoFactorResponse) {
        response = twoFactorResponse
      } else {
        throw error
      }
    }
    
    // Check if this is an authentication response (has token or requires_2fa) or integration response (has provider)
    if (response.token || (response.requires_2fa && response.pending_auth_token)) {
      isInviteAuth.value = Boolean(response.is_invited)
      authIntention.value = buildAuthIntention(response.auth_intention)
      // Authentication flow - user was not logged in
      // handleAuthSuccess will check for requires_2fa and show modal if needed
      await authFlow.handleAuthSuccess(response, provider, response.new_user)
      
      // If 2FA modal is shown, don't redirect yet (handled in handleTwoFactorVerifiedAndRedirect)
      if (showTwoFactorModal.value) {
        loading.value = false
        return
      }
      
      await finishAuthentication({
        isNewUser: Boolean(response.new_user),
        isInvited: isInviteAuth.value,
        source: provider,
      })
    } else if (response.provider) {
      // Integration flow - user was already logged in, provider was connected
      if (window.opener) {
        try {
          await providerMessage.send(window.opener, {
            useMessageChannel: false,
            waitForAcknowledgment: false
          })
          
          if (response.autoClose) {
            window.close()
          } else {
            useAlert().success(t('oauth.callback.provider_connected', { provider: response.provider.name }))
            loading.value = false
          }
        } catch {
          if (!response.autoClose) {
            useAlert().success(t('oauth.callback.provider_connected', { provider: response.provider.name }))
            loading.value = false
          }
        }
      } else {
        // No opener (tab or cross-context) → rely on useWindowMessage (BC under the hood)
        await providerMessage.send(null, { waitForAcknowledgment: false })
        if (response.autoClose) {
          window.close()
        } else {
          useAlert().success(t('oauth.callback.provider_connected', { provider: response.provider.name }))
          const returnTo = safeIntention(response.intention)
          router.push(returnTo ?? { name: "home" })
        }
      }
    } else {
      throw new Error(t('oauth.callback.unexpected_response'))
    }
  } catch (error) {
    console.error("[OAuth Callback] Social login error:", error)
    callbackError.value = error.response?._data?.message
      || error.response?.data?.message
      || error.data?.message
      || t('oauth.callback.login_failed')
    loading.value = false
  }
}

const handleTwoFactorCancel = () => {
  handleTwoFactorCancelFromFlow()
  router.push({ name: 'login' })
}

const handleTwoFactorVerifiedAndRedirect = async (tokenData) => {
  const authContext = await handleTwoFactorVerified(tokenData)

  await finishAuthentication({
    isNewUser: Boolean(authContext?.isNewUser),
    isInvited: isInviteAuth.value,
    source: authContext?.source || route.params.provider,
  })
}

onMounted(() => {
  // Set a timeout to ensure we don't get stuck in loading state
  const timeoutId = setTimeout(() => {
    if (loading.value) {
      loading.value = false
      callbackError.value = t('oauth.callback.timed_out')
      console.error("Social login timed out")
    }
  }, 10000) // 10 second timeout
  
  handleCallback().finally(() => {
    clearTimeout(timeoutId)
  })
})
</script>
<template>
  <AuthEntryScaffold
    mode="login"
    :title="t('auth.callback.title')"
    :subtitle="t('auth.callback.subtitle')"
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
          {{ showTwoFactorModal ? t('auth.callback.verifying_code') : t('auth.callback.completing_signin') }}
        </h2>
        <p class="mt-1 text-sm text-ink-600">{{ t('auth.callback.wait') }}</p>
      </div>
    </div>
    <div v-else-if="error" class="space-y-3">
        <UAlert
          icon="i-heroicons-exclamation-triangle"
          color="error"
          variant="subtle"
          class="w-full rounded-lg"
          :title="t('auth.callback.auth_failed')"
          :description="error"
        />
        <UButton
          v-if="linkToken"
          class="min-h-12 rounded-lg"
          block
          color="primary"
          :label="t('auth.callback.link_existing_account')"
          @click="goToLinkLogin"
        />
        <UButton
          class="min-h-12 rounded-lg"
          block
          color="neutral"
          variant="outline"
          :to="{ name: 'login' }"
          :label="t('auth.callback.back_to_login')"
        />
    </div>
  </AuthEntryScaffold>
</template>

<script setup>
import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import { oidcApi } from "~/api/oidc"
import { usePostAuthNavigation } from "~/composables/usePostAuthNavigation"
import { readableMessage } from '~/lib/server-message.js'

const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const loading = ref(true)
const error = ref(null)
const linkToken = ref(null)
const { startLink } = useOidcLinking()
const { navigateAfterAuth } = usePostAuthNavigation()
const authFlow = useAuthFlow()
const { showTwoFactorModal, pendingAuthToken, handleTwoFactorVerified, handleTwoFactorCancel: handleTwoFactorCancelFromFlow, handleTwoFactorError } = authFlow

definePageMeta({ layout: 'empty' })
useOpnSeoMeta({
  title: t('auth.callback.title'),
  noindex: true,
})

const handleCallback = async () => {
  const slug = route.params.slug
  
  try {
    // Build query params object from route
    const queryParams = {}
    Object.keys(route.query).forEach(key => {
      if (route.query[key]) {
        queryParams[key] = route.query[key]
      }
    })
    
    // Call the OIDC callback endpoint to process authorization code
    let response
    try {
      response = await oidcApi.callback(slug, queryParams)
    } catch (error) {
      // Handle 422 responses that indicate 2FA is required (not validation errors)
      const twoFactorResponse = handleTwoFactorError(error)
      if (twoFactorResponse) {
        response = twoFactorResponse
      } else {
        throw error
      }
    }
    
    // Handle authentication success (handles both 2FA and non-2FA cases)
    // handleAuthSuccess will check for requires_2fa and show modal if needed
    await authFlow.handleAuthSuccess(response, 'oidc', response.new_user)
    
    // If 2FA modal is shown, don't redirect yet (handled in handleTwoFactorVerifiedAndRedirect)
    if (showTwoFactorModal.value) {
      loading.value = false
      return
    }
    
    // No 2FA required, proceed with redirect
    // Response should contain token and user when 2FA is not required
    if (!response.token || !response.user) {
      throw new Error(t('errors.oidc_unexpected_response'))
    }
    
    const isNewUser = Boolean(response.new_user)
    await navigateAfterAuth({ isNewUser })
    useAlert().success(isNewUser
      ? t('auth.callback.oidc_signed_up')
      : t('auth.callback.signed_in'))
  } catch (err) {
    console.error("[OIDC Callback] Authentication error:", err)
    
    const errorResponse = err.response?._data || {}
    const errorMessage = readableMessage(errorResponse?.message) || t('auth.callback.auth_failed')
    error.value = errorMessage
    
    // Handle specific error cases
    if (errorResponse.error === 'oidc_account_link_required' && errorResponse.link_token) {
      error.value = t('auth.callback.account_exists_link')
      linkToken.value = errorResponse.link_token
    } else if (errorMessage.includes('account with this email already exists')) {
      error.value = t('auth.callback.account_exists_admin')
    } else if (errorMessage.includes('blocked')) {
      error.value = t('auth.callback.account_blocked')
    }
    
    loading.value = false
  }
}

const handleTwoFactorCancel = () => {
  handleTwoFactorCancelFromFlow()
  router.push({ name: 'login' })
}

const goToLinkLogin = () => {
  startLink(linkToken.value)
}

const handleTwoFactorVerifiedAndRedirect = async (tokenData) => {
  const authContext = await handleTwoFactorVerified(tokenData)
  const isNewUser = Boolean(authContext?.isNewUser)

  await navigateAfterAuth({ isNewUser })
  useAlert().success(isNewUser
    ? t('auth.callback.oidc_signed_up')
    : t('auth.callback.signed_in'))
}

onMounted(() => {
  // Set a timeout to ensure we don't get stuck in loading state
  const timeoutId = setTimeout(() => {
    if (loading.value) {
      loading.value = false
      error.value = t('auth.callback.auth_timed_out')
    }
  }, 10000) // 10 second timeout
  
  handleCallback().finally(() => {
    clearTimeout(timeoutId)
  })
})
</script>

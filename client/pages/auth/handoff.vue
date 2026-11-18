<template>
  <AuthEntryScaffold
    mode="login"
    :title="t('auth.handoff.title')"
    :subtitle="t('auth.handoff.subtitle')"
  >
    <TwoFactorVerificationModal
      v-if="pendingAuthToken"
      :show="showTwoFactorModal"
      :pending-auth-token="pendingAuthToken"
      @verified="onTwoFactorVerified"
      @cancel="onTwoFactorCancel"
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
/*
 * The one-time sign-in a Fireberry component hands to formy.co.il ("edit in
 * Formy", "upgrade"). The token rides in the URL fragment, which never
 * reaches a server or a Referer header, and is erased from the address bar
 * before anything else happens. The API signs in through the same path as a
 * password sign-in, so two-factor verification still applies.
 */
import AuthEntryScaffold from '~/components/pages/auth/AuthEntryScaffold.vue'
import { fireberryHandoffApi } from '~/api/fireberry'
import { readableMessage } from '~/lib/server-message.js'

const { t } = useI18n()
const router = useRouter()
const loading = ref(true)
const error = ref(null)
const nextPath = ref('/home')
const authFlow = useAuthFlow()
const { showTwoFactorModal, pendingAuthToken, handleTwoFactorVerified, handleTwoFactorCancel, handleTwoFactorError } = authFlow

definePageMeta({ layout: 'empty' })
useOpnSeoMeta({ title: t('auth.handoff.title'), noindex: true })

function readToken() {
  const match = /(?:^#|&)t=([A-Za-z0-9]{48})(?:&|$)/.exec(window.location.hash || '')
  window.history.replaceState(window.history.state, '', window.location.pathname)
  return match ? match[1] : null
}

function goNext() {
  reloadNuxtApp({ path: nextPath.value || '/home' })
}

async function exchange() {
  const token = readToken()
  if (!token) {
    error.value = t('auth.handoff.missing')
    loading.value = false
    return
  }

  let response
  try {
    response = await fireberryHandoffApi.exchange(token)
  } catch (err) {
    const twoFactor = handleTwoFactorError(err)
    if (!twoFactor) {
      const status = err?.response?.status
      error.value = status === 410
        ? t('auth.handoff.expired')
        : (readableMessage(err?.response?._data?.message) || t('auth.callback.auth_failed'))
      loading.value = false
      return
    }
    response = twoFactor
  }

  if (typeof response?.next === 'string' && response.next.startsWith('/') && !response.next.startsWith('//')) {
    nextPath.value = response.next
  }

  await authFlow.handleAuthSuccess(response, 'fireberry')
  if (showTwoFactorModal.value) {
    loading.value = false
    return
  }

  goNext()
}

async function onTwoFactorVerified(tokenData) {
  await handleTwoFactorVerified(tokenData)
  goNext()
}

function onTwoFactorCancel() {
  handleTwoFactorCancel()
  router.push({ name: 'login' })
}

onMounted(() => {
  exchange()
})
</script>

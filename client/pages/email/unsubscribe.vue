<template>
  <div
    :dir="direction"
    class="auth-shell min-h-screen py-10 sm:py-14"
  >
    <div class="mx-auto flex w-full max-w-md flex-col px-4">
      <section
        class="auth-card p-6 text-center sm:p-8"
        :role="status === 'error' ? 'alert' : 'status'"
        aria-live="polite"
      >
        <template v-if="status === 'loading'">
          <UIcon
            name="i-heroicons-arrow-path"
            class="mx-auto h-10 w-10 animate-spin text-brand-600"
            aria-hidden="true"
          />
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('email_unsubscribe.loading_title') }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-600">
            {{ $t('email_unsubscribe.loading_body') }}
          </p>
        </template>

        <template v-else-if="status === 'success'">
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600"
            aria-hidden="true"
          >
            <UIcon
              name="i-heroicons-check-circle"
              class="h-7 w-7"
            />
          </div>
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('email_unsubscribe.success_title') }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-600">
            {{ message || $t('email_unsubscribe.success_body') }}
          </p>

          <div class="mt-6 space-y-3">
            <UButton
              class="min-h-11 w-full justify-center"
              color="neutral"
              variant="soft"
              size="md"
              :loading="resubscribing"
              :disabled="resubscribing || !resubscribeUrl"
              :label="$t('email_unsubscribe.resubscribe')"
              data-test="resubscribe"
              @click="resubscribe"
            />
            <UButton
              class="min-h-11 w-full justify-center"
              color="neutral"
              variant="ghost"
              size="md"
              :to="preferencesLink"
              :label="$t('email_unsubscribe.manage_preferences')"
            />
          </div>

          <p
            v-if="resubscribeError"
            class="mt-4 text-sm font-medium text-red-600"
          >
            {{ resubscribeError }}
          </p>
        </template>

        <template v-else-if="status === 'resubscribed'">
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 text-brand-700"
            aria-hidden="true"
          >
            <UIcon
              name="i-heroicons-bell"
              class="h-7 w-7"
            />
          </div>
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('email_unsubscribe.resubscribed_title') }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-600">
            {{ message || $t('email_unsubscribe.resubscribed_body') }}
          </p>
          <UButton
            class="mt-6 min-h-11 w-full justify-center"
            color="primary"
            size="md"
            :to="preferencesLink"
            :label="$t('email_unsubscribe.manage_preferences')"
          />
        </template>

        <template v-else>
          <div
            class="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600"
            aria-hidden="true"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle"
              class="h-7 w-7"
            />
          </div>
          <h1 class="mt-4 text-xl font-semibold text-ink-900">
            {{ $t('email_unsubscribe.error_title') }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-ink-600">
            {{ errorMessage }}
          </p>
          <UButton
            class="mt-6 min-h-11 w-full justify-center"
            color="primary"
            size="md"
            :to="{ path: '/settings/notifications' }"
            :label="$t('email_unsubscribe.manage_preferences')"
          />
        </template>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { emailConsentApi } from '~/api/emailConsent'
import { readableMessage } from '~/lib/server-message.js'
import { useAppDirection } from '~/composables/useAppDirection'

definePageMeta({ layout: 'default' })

const route = useRoute()
const { t } = useI18n()
const { direction } = useAppDirection()

const status = ref('loading')
const message = ref('')
const errorMessage = ref('')
const resubscribeUrl = ref('')
// The signed settings link the API hands back, so a reader with no session
// reaches their settings instead of a sign-in wall. Without one (a broken
// link), the settings page asks them to sign in.
const preferencesPath = ref('')
const preferencesLink = computed(() => preferencesPath.value || { path: '/settings/notifications' })
const resubscribing = ref(false)
const resubscribeError = ref('')

function statusCode(error) {
  return error?.status ?? error?.statusCode ?? error?.response?.status
}

function serverMessage(error) {
  return error?.data?.message ?? error?.response?._data?.message
}

function friendlyError(error) {
  if (statusCode(error) === 401 || statusCode(error) === 403) {
    return t('email_unsubscribe.link_expired')
  }

  return serverMessage(error) || t('email_unsubscribe.error_body')
}

function rawSearchFromRoute() {
  const fullPath = String(route.fullPath || '')
  const queryIndex = fullPath.indexOf('?')

  return queryIndex === -1 ? '' : fullPath.slice(queryIndex)
}

function currentRawSearch() {
  if (import.meta.client && window.location.search) {
    return window.location.search
  }

  return rawSearchFromRoute()
}

function hasSignature(rawSearch) {
  return /(?:^\?|&)signature=/.test(String(rawSearch || ''))
}

function pathFromUrl(url) {
  if (!url) return ''

  try {
    const base = import.meta.client ? window.location.origin : 'https://formy.co.il'
    const parsed = new URL(url, base)

    return hasSignature(parsed.search) ? `${parsed.pathname}${parsed.search}` : ''
  } catch {
    return ''
  }
}

function rawSearchFromUrl(url) {
  if (!url) return ''

  try {
    const base = import.meta.client ? window.location.origin : 'https://formy.co.il'

    return new URL(url, base).search
  } catch {
    return ''
  }
}

function unsubscribe() {
  const rawSearch = currentRawSearch()

  if (!hasSignature(rawSearch)) {
    status.value = 'error'
    errorMessage.value = t('email_unsubscribe.link_expired')
    return Promise.resolve()
  }

  status.value = 'loading'
  errorMessage.value = ''

  return emailConsentApi.unsubscribe(rawSearch)
    .then((response) => {
      message.value = readableMessage(response?.message) || ''
      resubscribeUrl.value = response?.resubscribe_url || ''
      preferencesPath.value = pathFromUrl(response?.preferences_url)
      status.value = 'success'
    })
    .catch((error) => {
      errorMessage.value = friendlyError(error)
      status.value = 'error'
    })
}

function resubscribe() {
  const rawSearch = rawSearchFromUrl(resubscribeUrl.value)

  if (!hasSignature(rawSearch)) {
    resubscribeError.value = t('email_unsubscribe.resubscribe_error')
    return Promise.resolve()
  }

  resubscribing.value = true
  resubscribeError.value = ''

  return emailConsentApi.resubscribe(rawSearch)
    .then((response) => {
      message.value = readableMessage(response?.message) || ''
      preferencesPath.value = pathFromUrl(response?.preferences_url) || preferencesPath.value
      status.value = 'resubscribed'
    })
    .catch((error) => {
      resubscribeError.value = friendlyError(error)
    })
    .finally(() => {
      resubscribing.value = false
    })
}

onMounted(unsubscribe)

useOpnSeoMeta({
  title: t('email_unsubscribe.seo_title'),
  robots: 'noindex, nofollow',
})

useHead({
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})
</script>

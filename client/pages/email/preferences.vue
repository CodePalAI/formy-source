<template>
  <div
    :dir="direction"
    class="auth-shell min-h-screen py-10 sm:py-14"
  >
    <div class="mx-auto flex w-full max-w-md flex-col px-4">
      <div
        class="auth-card p-6 text-center sm:p-8"
        role="status"
        aria-live="polite"
      >
        <UIcon
          name="i-heroicons-arrow-path"
          class="mx-auto h-10 w-10 animate-spin text-brand-600"
          aria-hidden="true"
        />
        <h1 class="mt-4 text-xl font-semibold text-ink-900">
          {{ $t('email_preferences_redirect.title') }}
        </h1>
        <p class="mt-2 text-sm leading-relaxed text-ink-600">
          {{ $t('email_preferences_redirect.body') }}
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import { useAppDirection } from '~/composables/useAppDirection'

definePageMeta({ layout: 'default' })

const route = useRoute()
const { t } = useI18n()
const { direction } = useAppDirection()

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

onMounted(() => {
  navigateTo(`/settings/notifications${currentRawSearch()}`, { replace: true })
})

useOpnSeoMeta({
  title: t('email_preferences_redirect.seo_title'),
  robots: 'noindex, nofollow',
})

useHead({
  meta: [{ name: 'robots', content: 'noindex, nofollow' }],
})
</script>

<template>
  <div class="min-h-screen bg-neutral-50 px-4 py-10 text-start dark:bg-neutral-950">
    <div class="mx-auto max-w-2xl space-y-6">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.22em] text-neutral-500">Formy</p>
        <h1 class="mt-2 text-2xl font-semibold text-neutral-950 dark:text-neutral-50">{{ t('evidence.copy.page_title') }}</h1>
        <p class="mt-2 text-sm leading-6 text-neutral-600 dark:text-neutral-300">{{ t('evidence.copy.page_description') }}</p>
      </div>
      <EvidenceCopyPanel :token="token" />
    </div>
  </div>
</template>

<script setup>
import EvidenceCopyPanel from '~/components/evidence/EvidenceCopyPanel.vue'

const route = useRoute()
const { t } = useI18n()
const token = computed(() => String(route.params.token || ''))

definePageMeta({ layout: 'empty' })
useOpnSeoMeta({ title: t('evidence.copy.page_title'), robots: 'noindex, nofollow' }, true)
useHead({ meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

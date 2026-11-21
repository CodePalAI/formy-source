<template>
  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2" data-testid="studio-template-paths">
    <NuxtLink
      v-for="path in paths"
      :key="path.mode"
      :to="{ name: 'studio-templates-new', query: { mode: path.mode } }"
      class="path-card group relative flex flex-col rounded-2xl bg-white p-5 text-start shadow-xs ring-1 t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/70 focus-visible:ring-offset-2"
      :class="path.recommended ? 'ring-brand-200 hover:ring-brand-400' : 'ring-ink-200 hover:ring-ink-300'"
      :data-testid="`studio-template-path-${path.mode}`"
    >
      <span class="flex items-start justify-between gap-3">
        <span
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset"
          :class="path.recommended ? 'bg-brand-50 text-brand-700 ring-brand-100' : 'bg-ink-50 text-ink-600 ring-ink-200'"
          aria-hidden="true"
        >
          <UIcon :name="path.icon" class="h-5 w-5" />
        </span>
        <span v-if="path.recommended" class="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800 ring-1 ring-inset ring-brand-100">
          {{ t('studio.templates.path_word_badge') }}
        </span>
      </span>
      <span class="mt-4 text-base font-semibold text-ink-900">{{ path.title }}</span>
      <span class="mt-1 text-sm leading-6 text-ink-600">{{ path.body }}</span>
      <span class="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold" :class="path.recommended ? 'text-brand-700 group-hover:text-brand-800' : 'text-ink-700 group-hover:text-ink-900'">
        {{ path.cta }}
        <UIcon name="i-heroicons-arrow-small-left" class="h-4 w-4 ltr:-scale-x-100" aria-hidden="true" />
      </span>
    </NuxtLink>
  </div>
</template>

<script setup>
/** The two ways to a template: an organisation's own Word file (recommended), or the quick builder. */
import { computed } from 'vue'

const { t } = useI18n()

const paths = computed(() => [
  {
    mode: 'word',
    recommended: true,
    icon: 'i-heroicons-document-arrow-up',
    title: t('studio.templates.path_word_title'),
    body: t('studio.templates.path_word_body'),
    cta: t('studio.templates.path_word_cta'),
  },
  {
    mode: 'quick',
    recommended: false,
    icon: 'i-heroicons-squares-plus',
    title: t('studio.templates.path_quick_title'),
    body: t('studio.templates.path_quick_body'),
    cta: t('studio.templates.path_quick_cta'),
  },
])
</script>

<style scoped>
.path-card:active {
  transform: scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
  .path-card:active {
    transform: none;
  }
}
</style>

<template>
  <section
    class="border-b border-ink-100/80 bg-gradient-to-b from-white/90 to-surface-muted/45 backdrop-blur"
    :style="{ direction: 'rtl' }"
  >
    <div class="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-4">
      <h1 class="text-xl font-semibold text-ink-900">{{ t('dashboard.forms.title') }}</h1>

      <div class="surface-panel-soft flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-100/90 p-3 sm:p-3.5">
        <!-- Tabs (start side in RTL = right) -->
        <SegmentedControl
          :model-value="modelValueTab"
          :options="tabs"
          :aria-label="t('dashboard.forms.title')"
          size="sm"
          @update:model-value="$emit('update:tab', $event)"
        />

        <!-- Search + CTA (end side in RTL = left) -->
        <div class="flex items-center gap-2 flex-1 sm:flex-initial">
          <UInput
            :model-value="search"
            :dir="fieldDir(search)"
            :placeholder="t('dashboard.forms.search_placeholder')"
            icon="i-heroicons-magnifying-glass"
            class="min-w-0 sm:min-w-[280px]"
            @update:model-value="$emit('update:search', $event)"
          />

          <UButton
            color="primary"
            icon="i-heroicons-plus"
            :label="t('dashboard.forms.create_cta')"
            :to="{ name: 'forms-create' }"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  search: { type: String, default: '' },
  modelValueTab: { type: String, default: 'all' },
  counts: { type: Object, default: () => ({ all: 0, public: 0, draft: 0 }) },
})

defineEmits(['update:search', 'update:tab'])

const { t } = useI18n()

const tabs = computed(() => [
  { value: 'all', label: t('dashboard.forms.tabs.all', { count: props.counts?.all ?? 0 }) },
  { value: 'public', label: t('dashboard.forms.tabs.published', { count: props.counts?.public ?? 0 }) },
  { value: 'draft', label: t('dashboard.forms.tabs.draft', { count: props.counts?.draft ?? 0 }) },
])
</script>

<template>
  <div class="flex flex-col gap-2.5" role="search" :aria-label="t('studio.filters.aria')">
    <div class="flex flex-col gap-2 xl:flex-row xl:items-center">
      <UInput
        :model-value="search"
        :dir="fieldDir(search)"
        icon="i-heroicons-magnifying-glass"
        :placeholder="t('studio.filters.search')"
        :aria-label="t('studio.filters.search')"
        class="w-full xl:w-72"
        data-testid="studio-search"
        @update:model-value="emit('update:search', $event)"
      >
        <template v-if="search" #trailing>
          <UButton
            color="neutral"
            variant="link"
            size="xs"
            icon="i-heroicons-x-mark"
            :aria-label="t('studio.filters.clear_search')"
            @click="emit('update:search', '')"
          />
        </template>
      </UInput>

      <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center xl:flex-nowrap">
        <USelect
          :model-value="format ?? ALL"
          :items="formatItems"
          value-key="value"
          :aria-label="t('studio.filters.format.label')"
          class="sm:w-32"
          data-testid="studio-filter-format"
          @update:model-value="emit('update:format', $event === ALL ? null : $event)"
        />
        <USelect
          :model-value="language ?? ALL"
          :items="languageItems"
          value-key="value"
          :aria-label="t('studio.filters.language.label')"
          class="sm:w-32"
          data-testid="studio-filter-language"
          @update:model-value="emit('update:language', $event === ALL ? null : $event)"
        />
        <USelect
          v-if="folders.length"
          :model-value="folder ?? ALL"
          :items="folderItems"
          value-key="value"
          :aria-label="t('studio.filters.folder.label')"
          class="sm:w-36"
          data-testid="studio-filter-folder"
          @update:model-value="emit('update:folder', $event === ALL ? null : $event)"
        />
        <USelect
          :model-value="sort"
          :items="sortItems"
          value-key="value"
          :aria-label="t('studio.filters.sort.label')"
          icon="i-heroicons-arrows-up-down"
          class="sm:w-36"
          data-testid="studio-sort"
          @update:model-value="emit('update:sort', $event)"
        />
      </div>

      <p class="shrink-0 text-sm tabular-nums text-ink-500 xl:ms-auto" aria-hidden="true">
        <template v-if="!loading">{{ t('studio.library.results', { count: total }, total) }}</template>
      </p>
    </div>

    <div v-if="health || checkLabel || filtered" class="flex flex-wrap items-center gap-2">
      <span
        v-if="checkLabel"
        class="inline-flex items-center gap-1.5 rounded-full bg-brand-50 py-1 pe-1 ps-2.5 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200"
        data-testid="studio-filter-check"
      >
        <UIcon name="i-heroicons-funnel" class="h-3.5 w-3.5" aria-hidden="true" />
        <span dir="auto">{{ t('studio.health.filtering', { label: checkLabel }) }}</span>
        <button
          type="button"
          class="flex h-5 w-5 items-center justify-center rounded-full text-brand-700 t-fast hover:bg-brand-100"
          :aria-label="t('studio.health.show_all')"
          @click="emit('update:check', null)"
        >
          <UIcon name="i-heroicons-x-mark" class="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </span>
      <span
        v-if="health"
        class="inline-flex items-center gap-1.5 rounded-full bg-brand-50 py-1 pe-1 ps-2.5 text-xs font-medium text-brand-800 ring-1 ring-inset ring-brand-200"
      >
        <UIcon name="i-heroicons-funnel" class="h-3.5 w-3.5" aria-hidden="true" />
        {{ t('studio.health.filtering', { label: t(`studio.health.items.${health}.label`) }) }}
        <button
          type="button"
          class="flex h-5 w-5 items-center justify-center rounded-full text-brand-700 t-fast hover:bg-brand-100"
          :aria-label="t('studio.health.show_all')"
          @click="emit('update:health', null)"
        >
          <UIcon name="i-heroicons-x-mark" class="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </span>

      <UButton
        v-if="filtered"
        color="neutral"
        variant="link"
        size="xs"
        :label="t('studio.filters.clear')"
        data-testid="studio-clear-filters"
        @click="emit('clear')"
      />
    </div>
  </div>
</template>

<script setup>
/**
 * Search and narrow the library. Every value lives in the page (and its URL),
 * so the table, the "select all matching" count and a request's scope all
 * describe the same set of documents.
 */
import { computed } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const ALL = '__all'

const props = defineProps({
  search: { type: String, default: '' },
  format: { type: String, default: null },
  language: { type: String, default: null },
  folder: { type: String, default: null },
  health: { type: String, default: null },
  /** The active check's label, when the list is narrowed to a check. */
  checkLabel: { type: String, default: null },
  sort: { type: String, default: '-updated_at' },
  folders: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  loading: { type: Boolean, default: false },
})

const emit = defineEmits([
  'update:search', 'update:format', 'update:language', 'update:folder', 'update:sort', 'update:health', 'update:check', 'clear',
])

const { t } = useI18n()

const filtered = computed(() => Boolean(props.search || props.format || props.language || props.folder || props.health || props.checkLabel))

const formatItems = computed(() => [
  { value: ALL, label: t('studio.filters.format.all') },
  { value: 'pdf', label: t('studio.filters.format.pdf') },
  { value: 'docx', label: t('studio.filters.format.docx') },
  { value: 'doc', label: t('studio.filters.format.doc') },
])

const languageItems = computed(() => [
  { value: ALL, label: t('studio.filters.language.all') },
  ...['he', 'ar', 'mixed', 'other'].map(value => ({ value, label: t(`studio.filters.language.${value}`) })),
])

const folderItems = computed(() => [
  { value: ALL, label: t('studio.filters.folder.all') },
  ...props.folders.map(name => ({ value: name, label: name })),
])

const sortItems = computed(() => [
  { value: '-updated_at', label: t('studio.filters.sort.updated') },
  { value: 'title', label: t('studio.filters.sort.title') },
  { value: 'form_code', label: t('studio.filters.sort.code') },
])
</script>

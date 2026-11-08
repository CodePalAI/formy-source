<template>
  <div
    class="space-y-2"
    data-testid="variable-picker"
  >
    <UInput
      v-model="term"
      :dir="fieldDir(term)"
      size="xs"
      icon="i-heroicons-magnifying-glass"
      class="w-full"
      :placeholder="t('admin.backoffice.email_templates.variables.search')"
      data-testid="variable-search"
    />

    <p
      v-if="!rows.length"
      class="px-1 text-xs text-neutral-500"
    >
      {{ t('admin.backoffice.email_templates.variables.empty') }}
    </p>

    <div
      v-for="(items, group) in grouped"
      :key="group"
      class="space-y-0.5"
    >
      <p class="px-1 font-mono text-[11px] uppercase tracking-wide text-neutral-400">
        {{ group }}
      </p>
      <button
        v-for="row in items"
        :key="row.path"
        type="button"
        class="flex w-full items-baseline gap-2 rounded px-2 py-1 text-start hover:bg-neutral-100 dark:hover:bg-neutral-800"
        :data-testid="`variable-${row.path}`"
        @click="$emit('insert', `{{ ${row.path} }}`)"
      >
        <code class="shrink-0 text-xs text-primary-600 dark:text-primary-400">{{ row.field }}</code>
        <span class="truncate text-xs text-neutral-500">{{ row.description }}</span>
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import { flattenEmailVariables } from '~/lib/backoffice/emails.js'

const props = defineProps({
  // A flat map of path to metadata, already merged with the globals by the API.
  variables: { type: Object, default: () => ({}) },
})

defineEmits(['insert'])

const { t } = useI18n()

const term = ref('')

const rows = computed(() => {
  const all = flattenEmailVariables(props.variables)
  const needle = term.value.trim().toLowerCase()

  if (!needle) return all

  // Descriptions are Hebrew and paths are English, so an author searching for
  // either has to match against both.
  return all.filter(
    (row) => row.path.toLowerCase().includes(needle) || row.description.toLowerCase().includes(needle),
  )
})

const grouped = computed(() =>
  rows.value.reduce((acc, row) => {
    ;(acc[row.group] ||= []).push(row)
    return acc
  }, {}),
)
</script>

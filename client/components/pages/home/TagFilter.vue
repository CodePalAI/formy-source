<template>
  <!--
    Tag filter — collapses the available tags into a single dropdown so they
    never spill into a second wrapping row. Workspace-wide choices stay available
    across filters and pagination. The trigger shows the active tag.
  -->
  <UPopover
    v-if="tags.length"
    v-model:open="open"
    :content="{ align: 'start' }"
  >
    <button
      data-testid="dashboard-tag-filter"
      type="button"
      class="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-1"
      :class="modelValue
        ? 'border-brand-300 bg-brand-50 text-brand-700'
        : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300 hover:bg-ink-50'"
    >
      <UIcon
        name="i-heroicons-hashtag"
        class="h-4 w-4"
        :class="modelValue ? 'text-brand-500' : 'text-ink-400'"
      />
      <span class="max-w-[9rem] truncate">{{ modelValue || $t('dashboard.tags.button') }}</span>
      <UIcon name="i-heroicons-chevron-down" class="h-3.5 w-3.5 opacity-60" />
    </button>

    <template #content>
      <div class="max-h-72 w-56 overflow-y-auto p-1.5">
        <!-- All tags (clears the tag scope) -->
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm t-fast"
          :class="!modelValue ? 'bg-brand-50 text-brand-700' : 'text-ink-700 hover:bg-ink-50'"
          @click="select('')"
        >
          <UIcon name="i-heroicons-hashtag" class="h-4 w-4 text-ink-400" />
          <span class="flex-1 text-start">{{ $t('dashboard.tags.all') }}</span>
          <UIcon v-if="!modelValue" name="i-heroicons-check" class="h-4 w-4 text-brand-600" />
        </button>

        <div class="my-1 h-px bg-ink-100" aria-hidden="true" />

        <button
          v-for="tag in tags"
          :key="tag"
          type="button"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm t-fast"
          :class="modelValue === tag ? 'bg-brand-50 text-brand-700' : 'text-ink-700 hover:bg-ink-50'"
          @click="select(tag)"
        >
          <UIcon name="i-heroicons-hashtag" class="h-3.5 w-3.5 flex-shrink-0 text-ink-400" />
          <span class="min-w-0 flex-1 truncate text-start">{{ tag }}</span>
          <UIcon v-if="modelValue === tag" name="i-heroicons-check" class="h-4 w-4 flex-shrink-0 text-brand-600" />
        </button>
      </div>
    </template>
  </UPopover>
</template>

<script setup>
import { computed, ref } from 'vue'

const props = defineProps({
  // Legacy callers can still derive tags from their loaded forms.
  forms: { type: Array, default: () => [] },
  tags: { type: Array, default: () => [] },
  // Currently active tag (also forced into the available set so it never
  // disappears when the filtered list no longer contains other tags).
  modelValue: { type: String, default: '' },
})

const emit = defineEmits(['update:modelValue'])

const open = ref(false)
const { locale } = useI18n()

const tags = computed(() => {
  const set = new Set(props.tags.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim()))
  for (const form of props.forms) {
    if (Array.isArray(form?.tags)) {
      for (const tag of form.tags) {
        const trimmed = String(tag || '').trim()
        if (trimmed) set.add(trimmed)
      }
    }
  }
  if (props.modelValue) set.add(props.modelValue)
  return Array.from(set).sort((a, b) => a.localeCompare(b, locale.value))
})

function select(tag) {
  emit('update:modelValue', tag)
  open.value = false
}
</script>

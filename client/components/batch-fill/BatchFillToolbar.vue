<template>
  <div
    class="flex flex-wrap items-center gap-2"
    data-testid="batch-fill-toolbar"
  >
    <div class="flex min-h-11 items-center gap-1 rounded-full border border-ink-200 bg-white ps-1 pe-2">
      <button
        type="button"
        class="batch-fill-press flex min-h-9 items-center gap-2 rounded-full px-3 text-sm font-medium"
        :class="filterOn ? 'bg-ink-900 text-white' : 'text-ink-700 hover:bg-ink-50'"
        :aria-pressed="filterOn"
        data-testid="batch-fill-filter"
        @click="$emit('update:filterOn', !filterOn)"
      >
        <UIcon
          name="i-heroicons-funnel"
          class="size-4"
          aria-hidden="true"
        />
        {{ $t('batch_fill.toolbar.no_response_since') }}
      </button>
      <label class="sr-only" :for="sinceId">{{ $t('batch_fill.toolbar.since_label') }}</label>
      <input
        :id="sinceId"
        type="date"
        class="batch-fill-date min-h-9 rounded-full border-0 bg-transparent px-1 text-sm tabular-nums text-ink-900"
        dir="ltr"
        :value="since"
        @change="$emit('update:since', $event.target.value || since)"
      >
    </div>

    <div
      class="relative min-w-0 flex-1 basis-48"
      :dir="fieldDir(search)"
    >
      <UIcon
        name="i-heroicons-magnifying-glass"
        class="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink-400"
        aria-hidden="true"
      />
      <input
        type="search"
        class="min-h-11 w-full rounded-full border border-ink-200 bg-white ps-9 pe-3 text-sm text-ink-900 placeholder:text-ink-400"
        :value="search"
        :dir="fieldDir(search)"
        :placeholder="$t('batch_fill.toolbar.search')"
        :aria-label="$t('batch_fill.toolbar.search')"
        @input="$emit('update:search', $event.target.value)"
      >
    </div>

    <div
      v-if="selectable"
      class="flex items-center gap-1"
    >
      <UButton
        color="neutral"
        variant="ghost"
        size="md"
        class="batch-fill-press min-h-11"
        :disabled="visibleCount === 0"
        :label="$t('batch_fill.toolbar.select_shown', { count: visibleCount }, visibleCount)"
        data-testid="batch-fill-select-shown"
        @click="$emit('select-shown')"
      />
      <UButton
        v-if="selectedCount > 0"
        color="neutral"
        variant="ghost"
        size="md"
        class="batch-fill-press min-h-11"
        :label="$t('batch_fill.toolbar.clear_selection')"
        @click="$emit('clear-selection')"
      />
    </div>

    <p
      class="w-full text-xs text-ink-500 sm:w-auto sm:ms-auto"
      aria-live="polite"
    >
      {{ $t('batch_fill.toolbar.showing', { shown: visibleCount, total }, visibleCount) }}
    </p>
  </div>
</template>

<script setup>
import { useId } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

/**
 * The roster's one line of tools: who has had no response since a date (on by
 * default, from the 1st of this month in Israel), a search, and ticking every
 * row shown.
 */
defineProps({
  filterOn: { type: Boolean, default: true },
  since: { type: String, required: true },
  search: { type: String, default: '' },
  visibleCount: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  selectedCount: { type: Number, default: 0 },
  selectable: { type: Boolean, default: true },
})

defineEmits(['update:filterOn', 'update:since', 'update:search', 'select-shown', 'clear-selection'])

const sinceId = `batch-fill-since-${useId()}`
</script>

<style scoped>
.batch-fill-date::-webkit-calendar-picker-indicator {
  opacity: 0.6;
  cursor: pointer;
}
</style>

<template>
  <section
    class="rounded-xl border border-ink-100 bg-white"
    :aria-labelledby="headingId"
    data-testid="batch-fill-shared"
  >
    <h2 :id="headingId" class="m-0">
      <button
        type="button"
        class="batch-fill-press flex min-h-11 w-full items-center gap-3 rounded-xl px-4 py-2.5 text-start"
        :aria-expanded="open"
        :aria-controls="bodyId"
        @click="open = !open"
      >
        <UIcon
          name="i-heroicons-adjustments-horizontal"
          class="size-5 shrink-0 text-ink-500"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold text-ink-900">{{ $t('batch_fill.shared.title') }}</span>
          <span
            v-if="!open"
            class="block truncate text-xs text-ink-500"
          >{{ summary }}</span>
        </span>
        <UIcon
          name="i-heroicons-chevron-down"
          class="batch-fill-chevron size-4 shrink-0 text-ink-500"
          :class="{ 'rotate-180': open }"
          aria-hidden="true"
        />
      </button>
    </h2>

    <div
      v-show="open"
      :id="bodyId"
      class="border-t border-ink-100 px-4 pb-4 pt-3"
    >
      <p
        v-if="fields.length === 0"
        class="text-sm text-ink-500"
      >
        {{ $t('batch_fill.shared.none') }}
      </p>

      <div
        v-else
        class="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3"
      >
        <div
          v-for="field in fields"
          :key="field.id"
          class="min-w-0"
        >
          <label
            :for="inputId(field)"
            class="mb-1 flex items-center gap-1 text-[0.8125rem] font-medium text-ink-700"
          >
            <span class="truncate">{{ field.name }}</span>
            <span
              v-if="field.required"
              class="text-red-700"
              aria-hidden="true"
            >*</span>
          </label>
          <BatchFillCellEditor
            :id="inputId(field)"
            :field="field"
            :model-value="values[field.id] ?? null"
            :label="field.name"
            :invalid="!!errors[field.id]"
            :described-by="metaId(field)"
            @update:model-value="$emit('update', field.id, $event)"
          />
          <p
            :id="metaId(field)"
            class="mt-1 min-h-5 text-xs"
          >
            <span
              v-if="errors[field.id]"
              class="text-red-700"
            >{{ errors[field.id] }}</span>
            <span
              v-else-if="origins[field.id]"
              class="inline-flex items-center gap-1 text-ink-500"
            >
              <UIcon
                :name="originIcon(origins[field.id])"
                class="size-3.5"
                aria-hidden="true"
              />
              {{ $t(`batch_fill.shared.origin.${origins[field.id]}`) }}
            </span>
            <button
              v-else-if="field.id in suggestions"
              type="button"
              class="batch-fill-press inline-flex min-h-6 max-w-full items-center gap-1 rounded-md px-1.5 text-brand-700 underline decoration-brand-300 underline-offset-4 hover:decoration-brand-600"
              @click="$emit('use-suggestion', field.id)"
            >
              <span class="truncate">
                {{ $t('batch_fill.shared.suggestion') }}
                <BatchFillValue
                  :field="field"
                  :value="suggestions[field.id]"
                />
              </span>
              <span class="shrink-0 font-medium">{{ $t('batch_fill.shared.use_suggestion') }}</span>
            </button>
          </p>
        </div>
      </div>

      <p
        v-if="automaticFields.length"
        class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-ink-100 pt-3 text-xs text-ink-500"
      >
        <UIcon
          name="i-heroicons-sparkles"
          class="size-3.5"
          aria-hidden="true"
        />
        <span>{{ $t('batch_fill.shared.automatic') }}</span>
        <span
          v-for="field in automaticFields"
          :key="field.id"
          class="font-medium text-ink-700"
        >
          {{ field.name }}<template v-if="runningNumber && runningNumber.field_id === field.id && runningNumber.next">
            ({{ $t('batch_fill.shared.next_number') }} <bdi class="tabular-nums">{{ runningNumber.next }}</bdi>)
          </template>
        </span>
      </p>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, useId } from 'vue'
import BatchFillCellEditor from './BatchFillCellEditor.vue'
import BatchFillValue from './BatchFillValue.vue'
import { displayValue } from '~/lib/batch-fill/display.js'

/**
 * "ערכים לכל השורות": what every ticked row submits for the fields the list
 * does not hold. Dates start at today; a value the last two rounds agreed on
 * starts filled and says it came from last time; last time's value for
 * anything that changes by period is only offered, never filled in.
 */
const props = defineProps({
  fields: { type: Array, default: () => [] },
  automaticFields: { type: Array, default: () => [] },
  runningNumber: { type: Object, default: null },
  values: { type: Object, default: () => ({}) },
  origins: { type: Object, default: () => ({}) },
  suggestions: { type: Object, default: () => ({}) },
  errors: { type: Object, default: () => ({}) },
  defaultOpen: { type: Boolean, default: true },
})

defineEmits(['update', 'use-suggestion'])

const { t, locale } = useI18n()
const uid = useId()
const headingId = `batch-fill-shared-${uid}`
const bodyId = `batch-fill-shared-body-${uid}`
const open = ref(props.defaultOpen)

const inputId = field => `batch-fill-shared-${uid}-${field.id}`
const metaId = field => `batch-fill-shared-meta-${uid}-${field.id}`

function originIcon(origin) {
  return { today: 'i-heroicons-calendar', form: 'i-heroicons-document-text', previous: 'i-heroicons-arrow-uturn-left' }[origin] ?? 'i-heroicons-information-circle'
}

/** The collapsed line: the first values, a missing required one named. */
const summary = computed(() => {
  const parts = props.fields.slice(0, 3).map((field) => {
    const value = props.values[field.id]
    const text = displayValue(field, value, { locale: locale.value, t })
    return `${field.name}: ${text || (field.required ? t('batch_fill.shared.missing') : '—')}`
  })
  const rest = props.fields.length - parts.length
  if (rest > 0) parts.push(t('batch_fill.shared.more', { count: rest }, rest))
  return parts.join(' · ')
})
</script>

<style scoped>
.batch-fill-chevron {
  transition: transform var(--dur) var(--ease-out);
}

@media (prefers-reduced-motion: reduce) {
  .batch-fill-chevron {
    transition: none;
  }
}
</style>

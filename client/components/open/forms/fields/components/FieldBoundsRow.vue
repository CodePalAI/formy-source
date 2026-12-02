<template>
  <div>
    <div class="flex items-end gap-2">
      <text-input
        :name="minKey"
        native-type="number"
        :min="integer ? 0 : undefined"
        class="flex-1"
        :form="field"
        :label="minLabel"
        :placeholder="minPlaceholder"
        @update:model-value="onEdit"
      />
      <text-input
        :name="maxKey"
        native-type="number"
        :min="integer ? 1 : undefined"
        class="flex-1"
        :form="field"
        :label="maxLabel"
        :placeholder="maxPlaceholder"
        @update:model-value="onEdit"
      />
      <UButton
        icon="i-heroicons-backspace"
        color="neutral"
        variant="outline"
        class="mb-1 shrink-0 self-end"
        :disabled="!hasAnyValue"
        :title="$t('editor.field_options.clear_both_values')"
        :aria-label="$t('editor.field_options.clear_both_values')"
        @click="clear"
      />
    </div>

    <!--
      Both bounds are optional, so the only combination that can be wrong is
      one that contradicts itself. Saying so here is the difference between a
      form that rejects every answer and an author who knows why.
    -->
    <p
      v-if="isInverted"
      class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-20-solid"
        class="mt-0.5 size-3.5 shrink-0"
      />
      <span>{{ invertedMessage }}</span>
    </p>
    <InputHelp
      v-else-if="help"
      :help="help"
    />
  </div>
</template>

<script setup>
import InputHelp from '~/components/forms/core/components/InputHelp.vue'

/**
 * A pair of optional numeric bounds — "at least / at most".
 *
 * Shared by the number field's value limits and the multi-select's selection
 * counts because the failure mode is identical: nothing stops an author from
 * setting a floor above the ceiling, and the result is a field that rejects
 * every possible answer with a message that names neither bound.
 */
const props = defineProps({
  field: { type: Object, required: true },
  minKey: { type: String, required: true },
  maxKey: { type: String, required: true },
  minLabel: { type: String, required: true },
  maxLabel: { type: String, required: true },
  minPlaceholder: { type: String, default: '' },
  maxPlaceholder: { type: String, default: '' },
  /** Round to whole numbers — selection counts, not measurements. */
  integer: { type: Boolean, default: false },
  help: { type: String, default: '' },
  invertedMessage: { type: String, required: true },
})

const num = (value) => {
  if (value === '' || value === null || value === undefined) return null
  const parsed = typeof value === 'number' ? value : parseFloat(value)
  return Number.isFinite(parsed) ? parsed : null
}

const minValue = computed(() => num(props.field[props.minKey]))
const maxValue = computed(() => num(props.field[props.maxKey]))

const hasAnyValue = computed(() => minValue.value !== null || maxValue.value !== null)

const isInverted = computed(() => (
  minValue.value !== null && maxValue.value !== null && minValue.value > maxValue.value
))

/**
 * Normalise as the author types.
 *
 * A blank input has to store `null` rather than `''`: the server treats "no
 * bound" as absent, and an empty string is neither absent nor numeric, so it
 * reached the rule builder as `min:` with nothing after it.
 */
function onEdit() {
  ;[props.minKey, props.maxKey].forEach((key) => {
    const raw = props.field[key]
    if (raw === '' || raw === null || raw === undefined) {
      if (raw !== null) props.field[key] = null
      return
    }
    const parsed = num(raw)
    if (parsed === null) {
      props.field[key] = null
      return
    }
    const next = props.integer ? Math.round(parsed) : parsed
    if (next !== raw) props.field[key] = next
  })
}

function clear() {
  props.field[props.minKey] = null
  props.field[props.maxKey] = null
}
</script>

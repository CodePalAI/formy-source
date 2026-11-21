<template>
  <div>
    <div class="grid grid-cols-3 gap-2">
      <text-input
        :name="minKey"
        native-type="number"
        :form="field"
        :label="$t('editor.field_options.range.min')"
        @update:model-value="onEdit"
        @blur="normalize"
      />
      <text-input
        :name="maxKey"
        native-type="number"
        :form="field"
        :label="$t('editor.field_options.range.max')"
        @update:model-value="onEdit"
        @blur="normalize"
      />
      <text-input
        :name="stepKey"
        native-type="number"
        :min="0"
        :form="field"
        :label="$t('editor.field_options.range.step')"
        @update:model-value="onEdit"
        @blur="normalize"
      />
    </div>

    <!--
      The renderer builds its buttons by walking min -> max in `step`
      increments. A non-positive step makes that walk never terminate and a
      max below min makes it produce nothing, so both are reported here and
      repaired on blur rather than left to reach the preview.
    -->
    <p
      v-if="problem"
      class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-20-solid"
        class="mt-0.5 size-3.5 shrink-0"
      />
      <span>{{ problem }}</span>
    </p>

    <div
      v-else
      class="mt-2 flex items-center gap-1.5 text-xs text-ink-500"
    >
      <UIcon
        name="i-heroicons-eye-20-solid"
        class="size-3.5 shrink-0 text-ink-400"
      />
      <span class="truncate">{{ previewText }}</span>
    </div>
  </div>
</template>

<script setup>
import { scaleStepCount } from '~/lib/forms/scale-values.js'

/**
 * Min / max / step for the `scale` and `slider` fields.
 *
 * Three stacked full-width number inputs used to occupy half the panel for
 * what is one concept; they are one row here, and the row carries the
 * validation the fields never had. The three values are interdependent —
 * every combination the author can type has to be checked together, not
 * one input at a time.
 */
const props = defineProps({
  field: { type: Object, required: true },
  minKey: { type: String, required: true },
  maxKey: { type: String, required: true },
  stepKey: { type: String, required: true },
  /** `scale` renders one button per value, so its count has a practical cap. */
  variant: { type: String, default: 'scale' },
})

const { t } = useI18n()

const MAX_SCALE_STEPS = 20

/** Whether the author has changed a value, as opposed to merely tabbing through. */
const touched = ref(false)

const num = (value) => {
  const parsed = typeof value === 'number' ? value : parseFloat(value)
  return Number.isFinite(parsed) ? parsed : null
}

const minValue = computed(() => num(props.field[props.minKey]))
const maxValue = computed(() => num(props.field[props.maxKey]))
const stepValue = computed(() => num(props.field[props.stepKey]))

const stepCount = computed(() => {
  const min = minValue.value
  const max = maxValue.value
  const step = stepValue.value
  if (min === null || max === null || step === null || step <= 0 || max <= min) return null

  return scaleStepCount(min, max, step)
})

const problem = computed(() => {
  if (minValue.value === null || maxValue.value === null || stepValue.value === null) {
    return t('editor.field_options.range.incomplete')
  }
  if (stepValue.value <= 0) return t('editor.field_options.range.invalid_step')
  if (maxValue.value <= minValue.value) return t('editor.field_options.range.invalid_order')
  if (props.variant === 'scale' && stepCount.value > MAX_SCALE_STEPS) {
    return t('editor.field_options.range.too_many_steps', { count: stepCount.value, max: MAX_SCALE_STEPS })
  }
  return null
})

const previewText = computed(() => {
  if (props.variant === 'slider') {
    return t('editor.field_options.range.preview_slider', {
      min: minValue.value,
      max: maxValue.value,
      step: stepValue.value,
    })
  }
  return t('editor.field_options.range.preview_scale', { count: stepCount.value })
})

/**
 * Keep the stored values numeric while the author types.
 *
 * `<input type="number">` hands back `''` for a partially typed value such as
 * `-` or `1e`, and the renderer coerces whatever it finds with `parseFloat`.
 * Storing the raw string would have the field save as a string and compare as
 * one, which is how `"11" <= 5` started deciding how many buttons a scale had.
 */
function onEdit() {
  // The only signal that the author changed something rather than passing
  // through. `blur` alone is focus loss, and gating the widening below on it
  // meant clicking into a box to read a value and clicking away rewrote a
  // published scale.
  touched.value = true

  ;[props.minKey, props.maxKey, props.stepKey].forEach((key) => {
    const raw = props.field[key]
    if (raw === '' || raw === null || raw === undefined) return
    const parsed = num(raw)
    if (parsed !== null && parsed !== raw) props.field[key] = parsed
  })
}

function write(next) {
  Object.entries(next).forEach(([key, value]) => {
    if (props.field[key] !== value) props.field[key] = value
  })
}

/**
 * Repair a combination the renderer cannot draw at all.
 *
 * Deliberately narrow, because this also runs on mount: a field is repaired
 * the moment its settings are opened, and the editor autosaves. Only values
 * that would leave the respondent with a broken control are touched —
 * a missing bound, a max at or below its min, a step of zero or less.
 */
function repairStructure() {
  const isSlider = props.variant === 'slider'

  let min = minValue.value
  let max = maxValue.value
  let step = stepValue.value

  if (min === null) min = isSlider ? 0 : 1
  if (step === null || step <= 0) step = isSlider ? 5 : 1
  if (max === null || max <= min) max = min + step

  write({ [props.minKey]: min, [props.maxKey]: max, [props.stepKey]: step })
}

/**
 * Repair, then widen an unreasonably fine scale — but only after the author
 * has actually changed one of the three values.
 *
 * The widening is kept out of `repairStructure` and behind `touched` on
 * purpose. A published 0-100 scale is perfectly valid and simply long; running
 * the cap on mount rewrote its step to 6 the moment an author clicked the
 * field, and running it on a bare `blur` did the same to anyone who clicked
 * into a box to read it and clicked away. The editor autosaves, so either was
 * enough to ship the change and strand every answer between the new stops.
 */
function normalize() {
  repairStructure()

  if (!touched.value) return
  if (props.variant === 'slider') return

  const min = minValue.value
  const max = maxValue.value
  const step = stepValue.value
  if (min === null || max === null || step === null || step <= 0) return

  // One button per value: past this the row wraps into an unreadable block,
  // so widen the step instead of letting the renderer emit 400 buttons.
  const count = Math.floor((max - min) / step) + 1
  if (count > MAX_SCALE_STEPS) {
    write({ [props.stepKey]: Math.ceil((max - min) / (MAX_SCALE_STEPS - 1)) })
  }
}

onMounted(repairStructure)
</script>

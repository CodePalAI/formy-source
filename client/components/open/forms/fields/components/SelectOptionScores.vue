<template>
  <div class="space-y-2">
    <FieldSettingToggle
      :form="field"
      name="option_scores_enabled"
      :label="$t('editor.field_options.option_scores.enable_label')"
      :help="$t('editor.field_options.option_scores.enable_help')"
      @update:model-value="onToggle"
    />

    <!--
      Only the points table appears when scoring is on — the labels stay where
      the author already edits them. Duplicating the label inputs here would
      give one option two places to be renamed, and stacking a points box onto
      the existing option row (drag handle, image, label, delete) crowds it
      past the width of the editor panel.
    -->
    <template v-if="enabled">
      <div
        v-if="options.length"
        class="edge-clip relative overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-700"
      >
        <div
          v-for="(option, index) in options"
          :key="option.id || index"
          class="flex items-center gap-2 border-b border-neutral-200 bg-white px-2 py-1 last:border-b-0 dark:border-neutral-700 dark:bg-neutral-800"
        >
          <span
            class="min-w-0 flex-1 truncate text-xs text-neutral-700 dark:text-neutral-200"
            :title="option.name"
          >{{ option.name }}</span>

          <input
            :id="`option_${field.id}_${index}_score`"
            type="number"
            step="any"
            dir="ltr"
            inputmode="decimal"
            class="w-16 shrink-0 rounded border border-neutral-200 bg-transparent px-1.5 py-0.5 text-center text-xs tabular-nums text-neutral-900 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary dark:border-neutral-600 dark:text-neutral-100"
            :value="displayScore(option)"
            :aria-label="$t('editor.field_options.option_scores.points_for', { option: option.name })"
            @input="updateScore(index, $event.target.value)"
          >
        </div>
      </div>

      <p
        v-if="options.length"
        class="text-xs text-neutral-500"
      >
        {{ rangeHint }}
      </p>
      <p
        v-else
        class="text-xs text-neutral-500"
      >
        {{ $t('editor.field_options.option_scores.no_options') }}
      </p>
    </template>
  </div>
</template>

<script setup>
import FieldSettingToggle from './FieldSettingToggle.vue'
import { optionScore } from '~/lib/forms/computed/optionScores.js'

const props = defineProps({
  field: { type: Object, required: true },
})

const { t } = useI18n()

const enabled = computed(() => props.field.option_scores_enabled === true)
const options = computed(() => props.field[props.field.type]?.options || [])

/**
 * Blank reads as zero everywhere else, so the box shows the number the author
 * cleared it to rather than a `0` they did not type.
 */
const displayScore = (option) => (
  option?.score === null || option?.score === undefined ? '' : option.score
)

/**
 * The reachable total for *this* question. A bare list of points does not tell
 * an author what bands to write their result text against; the per-field span
 * adds up across questions in their head far more easily than the options do.
 */
const rangeHint = computed(() => {
  const scores = options.value.map(optionScore)
  if (scores.length === 0) return ''

  const min = props.field.type === 'multi_select'
    ? scores.filter(score => score < 0).reduce((sum, score) => sum + score, 0)
    : Math.min(...scores)
  const max = props.field.type === 'multi_select'
    ? scores.filter(score => score > 0).reduce((sum, score) => sum + score, 0)
    : Math.max(...scores)

  return t('editor.field_options.option_scores.range_hint', { min, max })
})

const writeOptions = (next) => {
  props.field[props.field.type] = {
    ...(props.field[props.field.type] || {}),
    options: next,
  }
}

/**
 * An option that has never been scored takes its position as its points, which
 * is the scale nearly every questionnaire uses and what an author would
 * otherwise type by hand for every row. Only `undefined` is filled: a box the
 * author deliberately cleared holds `null` and is left alone.
 */
const applyDefaultScores = () => {
  const current = options.value
  if (!current.some(option => option?.score === undefined)) return

  writeOptions(current.map((option, index) => (
    option?.score === undefined ? { ...option, score: index + 1 } : option
  )))
}

const onToggle = (value) => {
  props.field.option_scores_enabled = value
  if (value) applyDefaultScores()
}

// Options added, pasted, renamed or re-imported while scoring is on get the
// same positional default, so the table is never silently short a row. Keyed
// on the labels rather than the count because the legacy textarea editor
// rebuilds the whole list on every keystroke: a renamed option is a new row as
// far as the score table is concerned, and would otherwise sit there blank -
// reading as 0 - while the author believes it still carries its points.
//
// Immediate, because a field can arrive already scored but with unscored
// options - built by the AI generator, imported, or edited through the API -
// and an empty box that the server reads as 0 is the one thing this table
// exists to prevent.
watch(() => options.value.map(option => option?.id ?? option?.name).join('\u0000'), () => {
  if (enabled.value) applyDefaultScores()
}, { immediate: true })

const updateScore = (index, raw) => {
  const trimmed = String(raw ?? '').trim()
  const parsed = Number(trimmed)
  const score = trimmed === '' || !Number.isFinite(parsed) ? null : parsed

  writeOptions(options.value.map((option, optionIndex) => (
    optionIndex === index ? { ...option, score } : option
  )))
}
</script>

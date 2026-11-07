<template>
  <div>
    <select-input
      :form="calculation"
      name="kind"
      :id="`computed-kind-${fieldId}`"
      :options="kindOptions"
      :label="$t('editor.field_options.computed.calculation_label')"
      wrapper-class="mb-0"
    />

    <template v-if="!operands.length">
      <p class="mt-2 text-sm text-ink-500">
        {{ $t(referenceOptions.length
          ? 'editor.field_options.computed.builder_empty'
          : 'editor.field_options.computed.builder_no_fields') }}
      </p>
    </template>

    <template v-else>
      <!--
        Every question the author scored is one row of a twelve-row sum, and
        their names are whole sentences. Collapsed, the sum reads as the one
        fact that matters — it covers the scored questions, all of them — and
        expands only when the author wants to check which.
      -->
      <div
        v-if="coversAllScored && operands.length >= 5 && !expanded"
        class="mt-2 flex items-center gap-2 rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1.5 dark:border-neutral-700 dark:bg-neutral-800"
      >
        <UIcon
          name="i-heroicons-check-circle-20-solid"
          class="size-4 shrink-0 text-green-600"
        />
        <span class="min-w-0 flex-1 text-xs text-ink-700">
          {{ $t('editor.field_options.computed.builder_all_scored', { count: operands.length }) }}
        </span>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :label="$t('editor.field_options.computed.builder_expand')"
          @click="expanded = true"
        />
      </div>

      <!--
        Rows rather than chips: these names are sentences, and a wrapped chip
        cloud of sentences is less readable than the UUIDs it replaced. The
        operator sits in the gutter so the shape of the calculation is visible
        without reading a formula at all.
      -->
      <div
        v-else
        class="edge-clip relative mt-2 overflow-hidden rounded-md border border-neutral-200 dark:border-neutral-700"
      >
        <div
          v-for="(operand, index) in operands"
          :key="`${operand}-${index}`"
          class="flex items-center gap-2 border-b border-neutral-200 bg-white px-2 py-1.5 last:border-b-0 dark:border-neutral-700 dark:bg-neutral-800"
        >
          <span
            class="w-4 shrink-0 text-center text-sm text-ink-400"
            aria-hidden="true"
          >{{ index === 0 && kind !== CALCULATION_NEGATE ? '' : operatorGlyph }}</span>
          <span
            class="min-w-0 flex-1 truncate text-xs text-ink-700"
            :title="nameFor(operand)"
          >{{ nameFor(operand) }}</span>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-x-mark-20-solid"
            :aria-label="$t('editor.field_options.computed.builder_remove', { name: nameFor(operand) })"
            @click="removeOperand(index)"
          />
        </div>

        <div
          v-if="kind === CALCULATION_AVERAGE"
          class="bg-neutral-50 px-2 py-1 text-center text-xs text-ink-500 dark:bg-neutral-800/60"
        >
          {{ $t('editor.field_options.computed.builder_divided_by', { count: operands.length }) }}
        </div>
      </div>

      <p
        v-if="expanded && coversAllScored"
        class="mt-1"
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          :label="$t('editor.field_options.computed.builder_collapse')"
          @click="expanded = false"
        />
      </p>

      <p
        v-if="unknownOperands.length"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t('editor.field_options.computed.builder_unknown', { count: unknownOperands.length }) }}</span>
      </p>
    </template>

    <div class="mt-2 flex flex-wrap items-center gap-2">
      <UDropdownMenu
        v-if="addableOptions.length"
        :items="addMenuItems"
        :content="{ align: 'start' }"
        :ui="{ content: 'max-h-72 overflow-y-auto' }"
      >
        <UButton
          color="neutral"
          variant="outline"
          size="xs"
          icon="i-heroicons-plus-20-solid"
          :label="$t('editor.field_options.computed.insert_reference')"
        />
      </UDropdownMenu>

      <UButton
        v-if="missingScoredIds.length && maxOperands(kind) === Infinity"
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-heroicons-calculator-20-solid"
        :disabled="scoredAdditionTooLong"
        :label="$t(kind === CALCULATION_SUM
          ? 'editor.field_options.computed.insert_score_sum'
          : 'editor.field_options.computed.builder_add_scored', { count: scoredFieldIds.length })"
        @click="addAllScored"
      />
    </div>

    <p v-if="showLengthHelp" class="mt-2 text-xs text-amber-700 dark:text-amber-300" role="status">
      {{ $t('editor.field_options.computed.builder_length_help', { limit: MAX_FORMULA_LENGTH }) }}
    </p>

    <small
      v-if="atOperandLimit"
      class="mt-1 block text-xs text-ink-500"
    >
      {{ $t(kind === CALCULATION_NEGATE
        ? 'editor.field_options.computed.builder_negative_help'
        : 'editor.field_options.computed.builder_two_only') }}
    </small>
  </div>
</template>

<script setup>
/**
 * Numeric computed fields, authored as a calculation rather than as a formula.
 *
 * The stored value is still `{uuid} + {uuid} + …`, which is the right thing for
 * an engine and the wrong thing for a person: a twelve-question total is close
 * to five hundred characters of hex in which one wrong digit is invisible, and
 * reading it back with the field names substituted only trades that for a
 * paragraph of run-on sentences.
 *
 * This panel edits the calculation the formula expresses — a kind and the
 * fields it runs over — and regenerates the formula from it. Nothing new is
 * persisted: the plan is parsed back out of the formula every time, so a field
 * authored before this panel existed, or edited through the raw textarea or the
 * AI generator, opens here with no migration.
 */
import {
  CALCULATION_AVERAGE,
  CALCULATION_DIFFERENCE,
  CALCULATION_KINDS,
  CALCULATION_PRODUCT,
  CALCULATION_NEGATE,
  CALCULATION_SUM,
  buildFormula,
  maxOperands,
  parseFormulaPlan,
} from '~/lib/forms/computed/formulaBuilder.js'
import { MAX_FORMULA_LENGTH } from '~/lib/forms/computed/timeDifference.js'

const props = defineProps({
  modelValue: { type: String, required: false, default: '' },
  referenceOptions: { type: Array, required: false, default: () => [] },
  scoredFieldIds: { type: Array, required: false, default: () => [] },
  fieldId: { type: String, default: 'field' },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()

const expanded = ref(false)
const draftOperation = ref(null)
const rejectedForLength = ref(false)
watch(() => [props.fieldId, props.modelValue], () => {
  rejectedForLength.value = false
})

/** Sign shown in the gutter between operands, per calculation kind. */
const OPERATOR_GLYPHS = {
  [CALCULATION_SUM]: '+',
  [CALCULATION_DIFFERENCE]: '−',
  [CALCULATION_AVERAGE]: '+',
  [CALCULATION_PRODUCT]: '×',
  [CALCULATION_NEGATE]: '−',
}

const plan = computed(() => {
  const parsed = parseFormulaPlan(props.modelValue) || { kind: CALCULATION_SUM, operands: [] }
  const draft = draftOperation.value
  return draft?.fieldId === props.fieldId && draft.formula === props.modelValue
    ? { ...parsed, kind: draft.kind }
    : parsed
})

const operands = computed(() => plan.value.operands)
const operatorGlyph = computed(() => OPERATOR_GLYPHS[plan.value.kind])

const kindOptions = computed(() => CALCULATION_KINDS.map((value) => ({
  value,
  name: t(`editor.field_options.computed.calculation_${value}`),
})))

function write(kind, next) {
  const formula = buildFormula(kind, next)
  if (formula.length > MAX_FORMULA_LENGTH && formula.length >= props.modelValue.length) {
    rejectedForLength.value = true
    return
  }
  rejectedForLength.value = false
  // Empty and single-source formulas cannot encode every operation. Keep the
  // in-progress choice only for this field and the formula this panel wrote.
  draftOperation.value = { fieldId: props.fieldId, formula, kind }
  emit('update:modelValue', formula)
}

/**
 * `select-input` writes through `form[name]`, so the kind is exposed as a
 * one-key object that regenerates the formula on write.
 *
 * Switching to a difference drops every operand past the second rather than
 * leaving them in a formula that silently no longer reads them.
 */
const calculation = reactive({
  get kind() {
    return plan.value.kind
  },
  set kind(value) {
    write(value, operands.value.slice(0, maxOperands(value)))
  },
})

const kind = computed(() => plan.value.kind)

const namesById = computed(() => new Map(
  props.referenceOptions.map((option) => [option.id, option.name]),
))

const nameFor = (id) => namesById.value.get(id)
  || t('editor.field_options.computed.builder_missing_field')

/** Operands pointing at a field this form no longer has. */
const unknownOperands = computed(() => operands.value.filter((id) => !namesById.value.has(id)))

const atOperandLimit = computed(() => operands.value.length >= maxOperands(plan.value.kind))

const addableOptions = computed(() => (
  atOperandLimit.value
    ? []
    : props.referenceOptions.filter((option) => !operands.value.includes(option.id))
))

const addMenuItems = computed(() => [addableOptions.value.map((option) => ({
  label: option.name,
  disabled: buildFormula(plan.value.kind, [...operands.value, option.id]).length > MAX_FORMULA_LENGTH,
  onSelect: () => write(plan.value.kind, [...operands.value, option.id]),
}))])

const missingScoredIds = computed(() => (
  props.scoredFieldIds.filter((id) => !operands.value.includes(id))
))
const scoredOperands = computed(() => {
  const next = [...operands.value, ...missingScoredIds.value]
  const kept = props.scoredFieldIds.filter(id => next.includes(id))
  return [...next.filter(id => !props.scoredFieldIds.includes(id)), ...kept]
})
const scoredAdditionTooLong = computed(() => buildFormula(plan.value.kind, scoredOperands.value).length > MAX_FORMULA_LENGTH)
const showLengthHelp = computed(() => rejectedForLength.value || props.modelValue.length > MAX_FORMULA_LENGTH
  || (missingScoredIds.value.length > 0 && scoredAdditionTooLong.value)
  || addMenuItems.value[0].some(item => item.disabled))

/**
 * Whether the calculation is exactly the score total, which is the one case
 * where naming every operand is noise rather than information.
 */
const coversAllScored = computed(() => (
  props.scoredFieldIds.length > 0
  && operands.value.length === props.scoredFieldIds.length
  && missingScoredIds.value.length === 0
))

const removeOperand = (index) => write(
  plan.value.kind,
  operands.value.filter((_operand, at) => at !== index),
)
/**
 * Adds the scored questions the calculation is missing, in form order, so the
 * rows read in the same order the respondent answered them.
 */
const addAllScored = () => {
  write(plan.value.kind, scoredOperands.value)
}

// Only ever collapsed again by the author; a formula that grows into the score
// total while they are looking at the rows should not fold under them.
watch(() => coversAllScored.value, (covers) => {
  if (!covers) expanded.value = false
})
</script>

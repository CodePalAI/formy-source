<template>
  <FieldSettingsGroup
    :id="embedded ? `type-computed-${field.id}` : 'type-computed'"
    icon="i-heroicons-variable"
    :title="$t('editor.field_options.computed.section_title')"
  >

    <flat-select-input
      :form="choiceForm"
      name="mode"
      :id="`${field.id}-computed-mode`"
      class="mt-3"
      :options="modeOptions"
      :disable-options="disabledModes"
      :disable-options-tooltip="$t('editor.field_options.computed.mode_time_unavailable')"
      :label="$t('editor.field_options.computed.mode_label')"
      @update:model-value="onModeChange"
    />

    <!-- ─────────────  Time difference mode  ───────────── -->
    <template v-if="isTimeMode">
      <select-input
        :form="field"
        name="from_field"
        :id="`${field.id}-from-field`"
        class="mt-4"
        :options="dateFieldOptions"
        :label="$t('editor.field_options.computed.from_field_label')"
        @update:model-value="onEndpointChange"
      />
      <select-input
        :form="field"
        name="to_field"
        :id="`${field.id}-to-field`"
        class="mt-2"
        :options="dateFieldOptions"
        :label="$t('editor.field_options.computed.to_field_label')"
        @update:model-value="onEndpointChange"
      />

      <!--
        Endpoint hints are inline. Most describe a configuration that still
        works but produces a coarser result than the author probably expects,
        so it must be visible at authoring time rather than discovered from a
        respondent's answer. A `blocking` one produces no result at all, and
        says so in red — styling it like the coarse hints would read as "this
        still works, just roughly".
      -->
      <p
        v-for="warning in endpointWarnings"
        :key="warning.text"
        class="mt-2 flex items-start gap-1.5 text-xs"
        :class="warning.blocking ? 'text-red-600' : 'text-amber-700'"
      >
        <UIcon
          :name="warning.blocking ? 'i-heroicons-x-circle-20-solid' : 'i-heroicons-exclamation-triangle-20-solid'"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span class="min-w-0 break-words">{{ warning.text }}</span>
      </p>

      <!--
        Every option carries the string it actually produces, rendered from the
        same formatter the form uses. A static example ("3 שעות ו-30 דקות")
        was wrong the moment the author picked `דקות` or `שעון`.
      -->
      <flat-select-input
        :form="field"
        name="output_format"
        :id="`${field.id}-output-format`"
        class="mt-4"
        :options="outputFormatOptions"
        :label="$t('editor.field_options.computed.output_format_label')"
      >
        <template #option="{ option }">
          <ComputedOptionRow :option="option" />
        </template>
      </flat-select-input>
      <flat-select-input
        v-if="supportsStyle"
        :form="field"
        name="duration_style"
        :id="`${field.id}-duration-style`"
        class="mt-4"
        :options="durationStyleOptions"
        :label="$t('editor.field_options.computed.duration_style_label')"
      >
        <template #option="{ option }">
          <ComputedOptionRow :option="option" />
        </template>
      </flat-select-input>
      <toggle-switch-input
        v-if="supportsZeroUnits"
        :form="field"
        name="hide_zero_units"
        :id="`${field.id}-hide-zero-units`"
        class="mt-2"
        :label="$t('editor.field_options.computed.hide_zero_units_label')"
        :help="$t('editor.field_options.computed.hide_zero_units_help')"
      />

      <!--
        Display template. Lets the author wrap the number in their own
        sentence — "שהיתם אצלנו {value}" — instead of a bare "3 שעות ו-30 דקות".
      -->
      <text-input
        :form="field"
        name="display_template"
        :id="`${field.id}-display-template`"
        class="mt-4"
        :label="$t('editor.field_options.computed.template_label')"
        :placeholder="$t('editor.field_options.computed.template_placeholder')"
      />
      <div
        class="mt-1 text-xs"
        :class="displayTemplateError ? 'text-red-500' : 'text-ink-500'"
      >
        <template v-if="displayTemplateError">{{ displayTemplateError }}</template>
        <template v-else>{{ $t('editor.field_options.computed.template_help') }}</template>
      </div>

      <select-input
        :form="field"
        name="negative_behavior"
        :id="`${field.id}-negative-behavior`"
        class="mt-4"
        :options="negativeBehaviorOptions"
        :label="$t('editor.field_options.computed.negative_behavior_label')"
        :help="$t('editor.field_options.computed.negative_behavior_help')"
      />
      <text-input
        v-if="showsNegativeText"
        :form="field"
        name="negative_text"
        :id="`${field.id}-negative-text`"
        class="mt-2"
        :label="$t('editor.field_options.computed.negative_text_label')"
      />
      <text-input
        :form="field"
        name="empty_text"
        :id="`${field.id}-empty-text`"
        class="mt-4"
        :label="$t('editor.field_options.computed.empty_text_label')"
        :help="$t('editor.field_options.computed.empty_text_help')"
      />

      <!--
        Live preview, placed below every setting it reflects. The author never
        has to guess what a respondent will read: each branch — a normal
        result, the reversed-order one, and the not-yet-answered one — renders
        the exact output string.
      -->
      <div class="mt-4 rounded-md border border-ink-200 bg-ink-50 px-3 py-2">
        <div class="text-xs font-medium text-ink-500">
          {{ $t('editor.field_options.computed.preview_label') }}
        </div>
        <div class="mt-1 text-xs text-ink-500">
          {{ $t('editor.field_options.computed.preview_positive_prefix') }}
        </div>
        <div
          class="break-words text-sm font-medium text-ink-900"
          :dir="previewDirection"
        >
          {{ previewText }}
        </div>
        <div
          v-if="negativePreviewText"
          class="mt-1.5 border-t border-ink-200 pt-1.5 text-xs text-ink-500"
        >
          {{ negativePreviewPrefix }}
          <span class="break-words text-ink-700">{{ negativePreviewText }}</span>
        </div>
        <div class="mt-1.5 border-t border-ink-200 pt-1.5 text-xs text-ink-500">
          {{ $t('editor.field_options.computed.preview_empty_prefix') }}
          <span class="text-ink-700">{{ emptyPreviewText }}</span>
        </div>
      </div>
    </template>

    <div
      v-else-if="isDatePartMode"
      class="mt-4 space-y-3"
    >
      <select-input
        :id="`${field.id}-date-source`"
        :form="choiceForm"
        name="date_field"
        :options="calendarDateOptions"
        :label="$t('editor.field_options.computed.date_source_label')"
        :clearable="false"
        @update:model-value="syncFormula"
      />
      <select-input
        :id="`${field.id}-date-part`"
        :form="choiceForm"
        name="date_part"
        :options="datePartOptions"
        :label="$t('editor.field_options.computed.date_part_label')"
        :clearable="false"
        @update:model-value="syncFormula"
      />
      <p class="text-xs text-ink-500">
        {{ $t('editor.field_options.computed.date_part_help') }}
      </p>
      <p
        v-if="!calendarDateOptions.some(option => option.value === choiceForm.date_field)"
        class="text-xs text-amber-700"
      >
        {{ $t('editor.field_options.computed.date_source_missing') }}
      </p>
      <div class="rounded-md border border-ink-200 bg-ink-50 px-3 py-2 text-xs text-ink-700">
        {{ $t('editor.field_options.computed.date_part_example', { result: datePartExample }) }}
        <code
          class="mt-1 block break-all font-mono"
          dir="ltr"
          translate="no"
        >{{ model || '—' }}</code>
      </div>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        :label="$t('editor.field_options.computed.switch_to_formula')"
        @click="switchToFormulaMode"
      />
    </div>

    <!-- ─────────────  Numeric formula mode  ───────────── -->
    <div
      v-else
      class="mt-4"
    >
      <!--
        The calculation is authored as a calculation. The formula it produces is
        still the stored value and still editable below, but it is no longer the
        thing an author has to read to know what the field does.
      -->
      <ComputedFormulaBuilder
        v-if="!customFormula"
        v-model="model"
        :reference-options="referenceOptions"
        :scored-field-ids="scoredFieldIds"
        :field-id="field.id"
      />

      <template v-else>
        <label
          :for="textareaId"
          class="block text-sm font-medium text-ink-900 mb-1"
        >
          {{ $t('editor.field_options.computed.formula_label') }}
        </label>
        <!--
          Force LTR + monospace for the expression so author input stays
          readable in the otherwise-RTL editor panel. The textarea binds
          directly to `field.formula`.
        -->
        <textarea
          :id="textareaId"
          ref="formulaTextarea"
          v-model="model"
          dir="ltr"
          spellcheck="false"
          translate="no"
          autocomplete="off"
          autocapitalize="off"
          autocorrect="off"
          rows="3"
          :maxlength="maxLength"
          :aria-describedby="formulaMessageId"
          :aria-invalid="parseError ? 'true' : 'false'"
          class="w-full rounded-md border border-ink-300 bg-white px-3 py-2 font-mono text-base leading-6 text-ink-900 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-sm sm:leading-5"
          :placeholder="$t('editor.field_options.computed.formula_placeholder')"
          @blur="rememberCaret"
        />

        <!--
          Field ids are UUIDs, so a formula can only be written by hand if the
          author first hunts down each id. The picker inserts the reference at
          the caret, which is the only discoverable way to build a formula.
        -->
        <UDropdownMenu
          v-if="referenceOptions.length"
          :items="referenceMenuItems"
          :content="{ align: 'start' }"
          :ui="{ content: 'max-h-72 overflow-y-auto' }"
        >
          <UButton
            color="neutral"
            variant="outline"
            size="xs"
            class="mt-2"
            icon="i-heroicons-plus-20-solid"
            :label="$t('editor.field_options.computed.insert_reference')"
          />
        </UDropdownMenu>
        <UButton
          v-if="scoredFieldIds.length"
          color="neutral"
          variant="outline"
          size="xs"
          class="mt-2 ms-2"
          icon="i-heroicons-calculator-20-solid"
          :disabled="unsummedScoredFieldIds.length === 0"
          :label="$t('editor.field_options.computed.insert_score_sum', { count: scoredFieldIds.length })"
          @click="insertScoreSum"
        />

        <!--
          `items-start` keeps the counter on the first line of the help text,
          which now wraps to two or three lines on a narrow editor panel.
          `shrink-0` stops the flex row from breaking "120/500" across lines.
          The message is `aria-live` so a validation error raised while typing
          is announced without the user having to leave the field.
        -->
        <div class="mt-1 flex items-start justify-between gap-2">
          <small
            :id="formulaMessageId"
            class="min-w-0 break-words text-xs text-ink-500"
            :class="{ 'text-red-500': parseError || insertionTooLong }"
            aria-live="polite"
          >
            <template v-if="parseError">{{ parseError }}</template>
            <template v-else-if="insertionTooLong">
              {{ $t('editor.field_options.computed.builder_length_help', { limit: maxLength }) }}
            </template>
            <template v-else>{{ $t('editor.field_options.computed.formula_help') }}</template>
          </small>
          <small
            class="text-xs text-ink-500 tabular-nums shrink-0"
            :class="{ 'text-red-500': isAtLimit }"
          >
            {{ length }}/{{ maxLength }}
          </small>
        </div>

        <!--
          Offered only while the formula is one the builder can express, so the
          author is never sent back to a panel that would quietly rewrite what
          they just wrote by hand.
        -->
        <UButton
          v-if="canReturnToBuilder"
          color="neutral"
          variant="ghost"
          size="xs"
          class="mt-1"
          icon="i-heroicons-arrow-uturn-left-20-solid"
          :label="$t('editor.field_options.computed.back_to_builder')"
          @click="customFormula = false"
        />
      </template>

      <small
        v-if="scoreRangeHint"
        class="mt-2 block text-xs text-ink-500"
      >
        {{ scoreRangeHint }}
      </small>

      <!--
        Non-blocking, like the time-mode endpoint warnings: a half-written
        formula is a normal intermediate state, and blocking the save is what
        made adding a computed field fail on the very first autosave.
      -->
      <p
        v-for="warning in formulaWarnings"
        :key="warning"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <span class="min-w-0 break-words">{{ warning }}</span>
      </p>

      <!--
        The result paragraphs a scored questionnaire ends with. Kept next to the
        total they read, because the ranges only mean anything against it.
      -->
      <ComputedScoreBands
        v-if="canAddScoreBands"
        :field="field"
        :range="scoreRange"
      />
      <p v-else-if="needsManualScoreBands" class="mt-2 text-xs text-ink-500">
        {{ $t('editor.field_options.computed.score_bands_manual_help') }}
      </p>

      <!--
        Describing the calculation in Hebrew is far more natural than assembling
        it from UUID references one menu pick at a time, but it is an escape
        hatch rather than the main path, so it sits with the raw formula.
      -->
      <UCollapsible
        v-model:open="numericAdvancedOpen"
        class="mt-4"
      >
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          class="px-0"
          :trailing-icon="numericAdvancedOpen ? 'i-heroicons-chevron-up-20-solid' : 'i-heroicons-chevron-down-20-solid'"
          :label="$t('editor.field_options.computed.advanced_label')"
        />
        <template #content>
          <div class="pt-2">
            <AiFormulaGenerator
              v-if="!embedded"
              :field-id="field?.id"
              :formula="model"
              :form-id="form?.id ?? null"
              :form-title="form?.title ?? ''"
              :reference-options="aiReferenceOptions"
              @accepted="onAiFormulaAccepted"
              @generated="onFormulaGenerated"
            />

            <template v-if="!customFormula">
              <div class="mt-2 rounded-md border border-ink-200 bg-ink-50 px-3 py-2">
                <div class="text-xs font-medium text-ink-500">
                  {{ $t('editor.field_options.computed.generated_formula_label') }}
                </div>
                <div
                  class="mt-1 break-all font-mono text-xs text-ink-700"
                  dir="ltr"
                  translate="no"
                >
                  {{ model || '—' }}
                </div>
              </div>
              <UButton
                color="neutral"
                variant="ghost"
                size="xs"
                class="mt-1"
                :label="$t('editor.field_options.computed.switch_to_formula')"
                @click="customFormula = true"
              />
            </template>
          </div>
        </template>
      </UCollapsible>

      <!--
        Numeric results get the same wrapper as durations, so an author can
        render "סה״כ לתשלום: {value} ₪" instead of a bare number.
      -->
      <text-input
        :form="field"
        name="display_template"
        :id="`${field.id}-display-template`"
        class="mt-4"
        :label="$t('editor.field_options.computed.template_label')"
        :placeholder="$t('editor.field_options.computed.template_placeholder_number')"
      />
      <div
        class="mt-1 text-xs"
        :class="displayTemplateError ? 'text-red-500' : 'text-ink-500'"
      >
        <template v-if="displayTemplateError">{{ displayTemplateError }}</template>
        <template v-else>{{ $t('editor.field_options.computed.template_help') }}</template>
      </div>
      <div
        v-if="numberPreviewText"
        class="mt-3 rounded-md border border-ink-200 bg-ink-50 px-3 py-2"
      >
        <div class="text-xs font-medium text-ink-500">
          {{ $t('editor.field_options.computed.preview_label') }}
        </div>
        <div class="mt-1 break-words text-sm font-medium text-ink-900">
          {{ numberPreviewText }}
        </div>
      </div>
    </div>

    <!--
      How the value lands in the form. Applies to both modes: a numeric
      computed field was previously locked into the greyed-out box with no way
      to render it as a plain line.
    -->
    <flat-select-input
      :form="choiceForm"
      name="display_style"
      :id="`${field.id}-display-style`"
      class="mt-4"
      :options="displayStyleOptions"
      :label="$t('editor.field_options.computed.display_style_label')"
    />

    <template v-if="isTimeMode">
      <!--
        Assembles the customer-facing outcome in one click: a sentence block
        that mentions this field and is shown only once the duration resolves.
        Without it an author has to independently discover both mentions and
        conditional logic to get a summary line.
      -->
      <UButton
        v-if="canAddSummaryLine"
        color="neutral"
        variant="outline"
        block
        class="mt-4"
        :disabled="summaryLineAdded"
        :icon="summaryLineAdded ? 'i-heroicons-check-20-solid' : 'i-heroicons-plus-20-solid'"
        :label="summaryLineAdded
          ? $t('editor.field_options.computed.summary_line_added')
          : $t('editor.field_options.computed.add_summary_line')"
        @click="addSummaryLine"
      />
      <small
        v-if="canAddSummaryLine"
        class="mt-1 block text-xs text-ink-500"
        aria-live="polite"
      >
        {{ summaryLineAdded
          ? $t('editor.field_options.computed.summary_line_added_help')
          : $t('editor.field_options.computed.add_summary_line_help') }}
      </small>

      <!-- Progressive disclosure: simple by default, the raw engine intact. -->
      <div class="mt-4 border-t border-ink-200 pt-3">
        <button
          type="button"
          class="flex w-full items-center justify-between rounded-sm text-xs font-medium text-ink-500 hover:text-ink-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          :aria-expanded="advancedOpen"
          @click="advancedOpen = !advancedOpen"
        >
          <span>{{ $t('editor.field_options.computed.advanced_label') }}</span>
          <UIcon
            :name="advancedOpen ? 'i-heroicons-chevron-up-20-solid' : 'i-heroicons-chevron-down-20-solid'"
            class="size-4"
            aria-hidden="true"
          />
        </button>
        <div
          v-if="advancedOpen"
          class="mt-2"
        >
          <div class="text-xs text-ink-500">
            {{ $t('editor.field_options.computed.generated_formula_label') }}
          </div>
          <code
            dir="ltr"
            translate="no"
            class="mt-1 block break-all rounded-md bg-ink-100 px-2 py-1.5 font-mono text-xs text-ink-700"
          >{{ model || '—' }}</code>
          <UButton
            color="neutral"
            variant="link"
            size="xs"
            class="mt-1 px-0"
            :label="$t('editor.field_options.computed.switch_to_formula')"
            @click="switchToFormulaMode"
          />
        </div>
      </div>
    </template>
  </FieldSettingsGroup>
</template>

<script>
import FieldSettingsGroup from './FieldSettingsGroup.vue'
import ComputedOptionRow from './ComputedOptionRow.vue'
import AiFormulaGenerator from './AiFormulaGenerator.vue'
import ComputedFormulaBuilder from './ComputedFormulaBuilder.vue'
import ComputedScoreBands from './ComputedScoreBands.vue'
import { useWorkingFormStore } from '~/stores/working_form'
import { resolveFormLanguage } from '~/lib/forms/form-language.js'
import {
  DURATION_FORMATS,
  DURATION_STYLES,
  formatDuration,
  isLtrDurationFormat,
} from '~/lib/forms/computed/formatDuration.js'
import {
  COMPUTED_MODE_NUMBER,
  COMPUTED_MODE_DATE_PART,
  COMPUTED_MODE_TIME_DIFFERENCE,
  COMPUTED_MODES,
  DEFAULT_COMPUTED_MODE,
  DISPLAY_STYLE_INPUT,
  DISPLAY_STYLE_TEXT,
  DISPLAY_STYLES,
  DISPLAY_TEMPLATE_MAX_LENGTH,
  MAX_FORMULA_LENGTH,
  NEGATIVE_BEHAVIOR_HIDE,
  NEGATIVE_BEHAVIOR_OVERNIGHT,
  NEGATIVE_BEHAVIOR_SHOW,
  NEGATIVE_BEHAVIOR_TEXT,
  REFERENCE_SCALE_CLOCK,
  applyDisplayTemplate,
  buildTimeDifferenceFormula,
  dateFieldScale,
  defaultTimeDifferenceConfig,
  extractFormulaReferences,
  hasComputedDependencyCycle,
  firstPairableDateFields,
  isValidDisplayTemplate,
  resolveComputedDisplay,
  resolveComputedDisplayStyle,
  resolveDurationConfig,
  selectableDateFields,
} from '~/lib/forms/computed/timeDifference.js'
import { FORMULA_FUNCTIONS, isEvaluableFormula } from '~/lib/forms/computed/evaluateExpression.js'
import { isBuildableFormula } from '~/lib/forms/computed/formulaBuilder.js'
import { optionScoresByLabel, scoredSelectFields, summedScoreRange } from '~/lib/forms/computed/optionScores.js'
import { DATE_PARTS, buildDatePartFormula, datePart, parseDatePartFormula } from '~/lib/forms/computed/dateParts.js'

/**
 * Layout blocks hold no answer, so they can never be referenced. Matched by
 * prefix, exactly as the server does (`str_starts_with($type, 'nf-')`), so a
 * layout block added later is excluded without touching this file.
 */
const isReferenceableType = (type) => typeof type === 'string' && type !== 'repeater' && !type.startsWith('nf-')

/**
 * Representative sample durations for the live preview and for the example
 * shown against each format/style option. `days_hours` gets a sample that
 * exercises all three of its components, so the author sees the list form
 * ("יומיים, 3 שעות ו-30 דקות") rather than a collapsed single segment.
 */
const PREVIEW_SECONDS = 12600
const PREVIEW_SECONDS_MULTI_DAY = 185400

/**
 * The stored value for a 22:00 → 06:00 shift: two clock times with no date
 * subtract to −16h, which `overnight` reads back as +8h.
 */
const PREVIEW_OVERNIGHT_SECONDS = -57600

/** Sample result for the numeric-mode template preview. */
const PREVIEW_NUMBER = 250

// Minimal structural validator. Mirrors the safe-character set the
// server's ArithmeticExpressionEvaluator accepts (digits, the four
// arithmetic operators, parens, decimals, whitespace) plus `{token}`
// references for field IDs. We do NOT execute the formula — server is
// authoritative on submit. We only surface an inline hint when the
// author has clearly typed something the engine will reject so they
// catch the error before save.
const ALLOWED_OUTSIDE_TOKEN = /^[\s0-9+\-*/().,]*$/
const TOKEN_PATTERN = /\{([a-zA-Z0-9_-]+)\}/g
const FUNCTION_PATTERN = new RegExp(`\\b(?:${Object.keys(FORMULA_FUNCTIONS).join('|')})\\b`, 'gi')

function detectParseError(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return null
  }
  if (value.length > MAX_FORMULA_LENGTH) {
    return 'length'
  }
  // Strip valid references and supported function names. Any remaining letters
  // are an unknown function, while commas are allowed through for the evaluator
  // to validate in their actual call context.
  const stripped = value.replace(TOKEN_PATTERN, '').replace(FUNCTION_PATTERN, '')
  if (!ALLOWED_OUTSIDE_TOKEN.test(stripped)) {
    return 'invalid_chars'
  }
  // Balanced parens.
  let depth = 0
  for (const ch of stripped) {
    if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    if (depth < 0) return 'unbalanced'
  }
  if (depth !== 0) return 'unbalanced'
  return null
}

export default {
  name: 'ComputedFieldOptions',
  components: {
    FieldSettingsGroup,
    ComputedOptionRow,
    AiFormulaGenerator,
    ComputedFormulaBuilder,
    ComputedScoreBands,
  },
  props: {
    field: {
      type: Object,
      required: true,
    },
    form: {
      type: Object,
      required: false,
      default: () => ({}),
    },
    embedded: { type: Boolean, default: false },
  },
  setup() {
    return { workingFormStore: useWorkingFormStore() }
  },
  data() {
    return {
      advancedOpen: false,
      numericAdvancedOpen: false,
      caretPosition: null,
      insertionTooLong: false,
      /**
       * Whether the raw formula is being edited by hand. Seeded from the stored
       * formula rather than persisted: a field carrying something the builder
       * cannot express must open on the textarea, and one that can must not be
       * held hostage to a flag set months ago.
       */
      customFormula: false,
    }
  },
  watch: {
    'field.id'() {
      this.insertionTooLong = false
      this.caretPosition = null
    },
    model() {
      this.insertionTooLong = false
    },
  },
  created() {
    if (this.field.mode != null && !COMPUTED_MODES.includes(this.field.mode)) {
      this.field.mode = DEFAULT_COMPUTED_MODE
    }
    if (this.field.display_style != null && !DISPLAY_STYLES.includes(this.field.display_style)) {
      this.field.display_style = resolveComputedDisplayStyle(this.field)
    }
    // The endpoints can stop being hours-only from a panel this one never
    // sees — unchecking "hours only" on a field that is already an endpoint.
    // `overnight` would then be selected but no longer listed, and a reversed
    // dated pair would read as "23 hours" instead of as an error.
    this.dropStaleOvernightBehavior()

    // An expression with parentheses, literals or mixed operators has no
    // guided form, so the panel opens where that formula can actually be
    // edited. Empty counts as buildable: a new field starts in the builder.
    this.customFormula = (this.field.formula ?? '').trim() !== ''
      && !isBuildableFormula(this.field.formula)
  },
  computed: {
    // Opening an older calculation must not create an edit after a field move.
    // Resolve missing choices for display; write them only when the owner edits.
    choiceForm() {
      const field = this.field
      return {
        get mode() { return field.mode ?? DEFAULT_COMPUTED_MODE },
        set mode(value) { field.mode = value },
        get display_style() { return resolveComputedDisplayStyle(field) },
        set display_style(value) { field.display_style = value },
        get date_field() { return field.date_field ?? parseDatePartFormula(field.formula)?.dateField ?? null },
        set date_field(value) { field.date_field = value },
        get date_part() { return field.date_part ?? parseDatePartFormula(field.formula)?.datePart ?? 'month' },
        set date_part(value) { field.date_part = value },
        ...(field.errors ? { errors: field.errors } : {}),
      }
    },
    textareaId() {
      return `computed-formula-${this.field?.id ?? 'field'}`
    },
    formulaMessageId() {
      return `${this.textareaId}-message`
    },
    model: {
      get() {
        return this.field?.formula ?? ''
      },
      set(value) {
        this.field.formula = value ?? ''
        this.insertionTooLong = false
      },
    },
    maxLength() {
      return MAX_FORMULA_LENGTH
    },
    length() {
      return (this.model || '').length
    },
    isAtLimit() {
      return this.length >= this.maxLength
    },
    parseErrorCode() {
      return detectParseError(this.model)
    },
    parseError() {
      const code = this.parseErrorCode
      if (!code) return null
      return this.$t(`editor.field_options.computed.error_${code}`)
    },
    isTimeMode() {
      return this.field?.mode === COMPUTED_MODE_TIME_DIFFERENCE
    },
    isDatePartMode() {
      return this.field?.mode === COMPUTED_MODE_DATE_PART
    },
    calendarDateOptions() {
      return this.dateFields.filter(field => !field.time_only).map(property => ({
        value: property.id,
        name: this.referenceName(property),
      }))
    },
    datePartOptions() {
      return DATE_PARTS.map(value => ({
        value,
        name: this.$t(`editor.field_options.computed.date_part_${value}`),
      }))
    },
    datePartExample() {
      return datePart('2026-09-09', this.choiceForm.date_part || 'month')
    },
    formLanguage() {
      return resolveFormLanguage(this.form)
    },
    dateFields() {
      return selectableDateFields(this.form?.properties)
    },
    dateFieldOptions() {
      return this.dateFields.map((property) => ({
        name: this.referenceName(property),
        value: property.id,
      }))
    },
    /**
     * The scale each chosen endpoint reads on — `clock` for an hours-only
     * field (seconds since midnight), `instant` for a dated one (epoch
     * seconds), null once it no longer resolves to a field in this form.
     */
    endpointScales() {
      const byId = Object.fromEntries(this.dateFields.map((property) => [property.id, property]))
      return {
        from: dateFieldScale(byId[this.field?.from_field]),
        to: dateFieldScale(byId[this.field?.to_field]),
      }
    },
    /** Both endpoints hours-only, which is the only case `overnight` can read. */
    isClockPair() {
      return this.endpointScales.from === REFERENCE_SCALE_CLOCK
        && this.endpointScales.to === REFERENCE_SCALE_CLOCK
    },
    hasScaleMismatch() {
      const { from, to } = this.endpointScales
      return Boolean(from && to && from !== to)
    },
    modeOptions() {
      return [
        {
          name: this.$t('editor.field_options.computed.mode_time'),
          value: COMPUTED_MODE_TIME_DIFFERENCE,
        },
        {
          name: this.$t('editor.field_options.computed.mode_number'),
          value: COMPUTED_MODE_NUMBER,
        },
        {
          name: this.$t('editor.field_options.computed.mode_date_part'),
          value: COMPUTED_MODE_DATE_PART,
        },
      ]
    },
    /**
     * Time mode needs two endpoints *on the same scale*: a duration between an
     * hours-only field and a dated one is undefined, so a form holding one of
     * each still cannot compute one. Offering the mode as a disabled option
     * with an explanation is clearer than hiding it, which would read as the
     * feature being missing rather than as a missing prerequisite.
     */
    disabledModes() {
      return this.firstPairableEndpoints() ? [] : [COMPUTED_MODE_TIME_DIFFERENCE]
    },
    /**
     * Each option carries the string the formatter produces for it, rendered
     * with the style the author currently has selected. Authored examples went
     * stale the moment they picked a different format — the panel used to
     * offer "קצר (3 שע׳ 30 דק׳)" next to a `שעון` format that has no styles.
     */
    outputFormatOptions() {
      return DURATION_FORMATS.map((value) => ({
        name: this.$t(`editor.field_options.computed.format_${value}`),
        value,
        example: this.durationExample(value, this.durationConfig.style),
        dir: isLtrDurationFormat(value) ? 'ltr' : null,
      }))
    },
    durationStyleOptions() {
      return DURATION_STYLES.map((value) => ({
        name: this.$t(`editor.field_options.computed.style_${value}`),
        value,
        example: this.durationExample(this.durationConfig.format, value),
        dir: isLtrDurationFormat(this.durationConfig.format) ? 'ltr' : null,
      }))
    },
    negativeBehaviorOptions() {
      const options = [
        {
          name: this.$t('editor.field_options.computed.negative_text_option'),
          value: NEGATIVE_BEHAVIOR_TEXT,
        },
        {
          name: this.$t('editor.field_options.computed.negative_show_option'),
          value: NEGATIVE_BEHAVIOR_SHOW,
        },
        {
          name: this.$t('editor.field_options.computed.negative_hide_option'),
          value: NEGATIVE_BEHAVIOR_HIDE,
        },
      ]

      // Only an hours-only pair can be read as crossing midnight: dated
      // endpoints already carry the day, so a negative result there is the
      // wrong order and nothing else.
      if (this.isClockPair) {
        options.push({
          name: this.$t('editor.field_options.computed.negative_overnight_option'),
          value: NEGATIVE_BEHAVIOR_OVERNIGHT,
        })
      }

      return options
    },
    displayStyleOptions() {
      return [
        {
          name: this.$t('editor.field_options.computed.display_style_text'),
          value: DISPLAY_STYLE_TEXT,
        },
        {
          name: this.$t('editor.field_options.computed.display_style_input'),
          value: DISPLAY_STYLE_INPUT,
        },
      ]
    },
    showsNegativeText() {
      return (this.field?.negative_behavior ?? NEGATIVE_BEHAVIOR_TEXT) === NEGATIVE_BEHAVIOR_TEXT
    },
    /** `clock` is fixed-shape and `minutes`/`decimal_hours` have a single unit. */
    supportsStyle() {
      return this.durationConfig.format !== 'clock'
    },
    supportsZeroUnits() {
      return ['hours_minutes', 'days_hours'].includes(this.durationConfig.format)
    },
    durationConfig() {
      return resolveDurationConfig(this.field, this.formLanguage)
    },
    previewSeconds() {
      return this.durationConfig.format === 'days_hours'
        ? PREVIEW_SECONDS_MULTI_DAY
        : PREVIEW_SECONDS
    },
    previewText() {
      const duration = formatDuration(this.previewSeconds, this.durationConfig) ?? ''
      return applyDisplayTemplate(this.field?.display_template, duration)
    },
    previewDirection() {
      // A template turns the read-out into a sentence, which must follow the
      // form's direction; the digits inside still resolve correctly on their
      // own under the bidi algorithm.
      if (isValidDisplayTemplate(this.field?.display_template)) return null
      return isLtrDurationFormat(this.durationConfig.format) ? 'ltr' : null
    },
    /**
     * Surfaced under the input rather than blocking the save: a half-typed
     * template is a normal intermediate state, and the runtime already falls
     * back to the bare value when the token is missing, so the worst case is
     * a sentence the author can see is not being applied.
     */
    displayTemplateError() {
      const template = this.field?.display_template
      if (typeof template !== 'string' || template === '') return null
      if (template.length > DISPLAY_TEMPLATE_MAX_LENGTH) {
        return this.$t('editor.field_options.computed.template_error_length')
      }
      if (!isValidDisplayTemplate(template)) {
        return this.$t('editor.field_options.computed.template_error_token')
      }
      return null
    },
    negativePreviewText() {
      // Rendered through the runtime formatter rather than re-deriving each
      // branch here, so the preview cannot say one thing while the form says
      // another.
      const display = resolveComputedDisplay(this.field, this.negativePreviewSeconds, {
        locale: this.formLanguage,
      })

      return display.isEmpty
        ? this.$t('editor.field_options.computed.preview_nothing')
        : display.text
    },
    isOvernightBehavior() {
      return this.field?.negative_behavior === NEGATIVE_BEHAVIOR_OVERNIGHT && this.isClockPair
    },
    /**
     * `overnight` only reads a shortfall of less than a day as a midnight
     * crossing, so the sample has to stay inside one — the multi-day sample
     * used elsewhere would fall through to the explanation branch.
     */
    negativePreviewSeconds() {
      return this.isOvernightBehavior ? PREVIEW_OVERNIGHT_SECONDS : -this.previewSeconds
    },
    negativePreviewPrefix() {
      return this.isOvernightBehavior
        ? this.$t('editor.field_options.computed.preview_overnight_prefix')
        : this.$t('editor.field_options.computed.preview_negative_prefix')
    },
    /**
     * What a respondent sees before either date is answered. It is the state
     * the field spends most of its life in, so leaving it to be discovered
     * from a live form is the wrong trade.
     */
    emptyPreviewText() {
      return this.field?.empty_text || this.$t('editor.field_options.computed.preview_nothing')
    },
    /**
     * Numeric mode has no live evaluation — the server is the only evaluator —
     * so the preview is offered solely to show what the wrapper sentence does
     * to a result, and only once one is authored.
     */
    numberPreviewText() {
      if (this.isTimeMode || !isValidDisplayTemplate(this.field?.display_template)) return ''
      return applyDisplayTemplate(this.field.display_template, String(PREVIEW_NUMBER))
    },
    endpointWarnings() {
      const warnings = []
      const selectedIds = [this.field?.from_field, this.field?.to_field].filter(Boolean)
      const resolved = selectedIds
        .map((id) => this.dateFields.find((property) => property.id === id))
        .filter(Boolean)

      // A stale endpoint is invisible otherwise: the select renders empty
      // while `from_field`/`to_field` still hold the old id, so the client
      // shows nothing and the server keeps storing a value.
      if (resolved.length < selectedIds.length) {
        warnings.push({ text: this.$t('editor.field_options.computed.warning_endpoint_unavailable') })
      }
      // The only blocking one: seconds-since-midnight and epoch seconds are
      // different scales, so both the live read-out and the stored value stay
      // empty until the pair is fixed. Styled as an error rather than a hint
      // because nothing about this configuration produces a result.
      if (this.hasScaleMismatch) {
        warnings.push({
          text: this.$t('editor.field_options.computed.warning_scale_mismatch'),
          blocking: true,
        })
      }
      // An hours-only field is all time and no date, so the "no time picker"
      // caveat is the opposite of true for it.
      if (resolved.some((property) => property.with_time !== true && property.time_only !== true)) {
        warnings.push({ text: this.$t('editor.field_options.computed.warning_without_time') })
      }
      if (resolved.some((property) => property.date_range === true)) {
        warnings.push({ text: this.$t('editor.field_options.computed.warning_date_range') })
      }
      if (
        this.field?.from_field
        && this.field?.to_field
        && this.field.from_field === this.field.to_field
      ) {
        warnings.push({ text: this.$t('editor.field_options.computed.warning_same_field') })
      }

      return warnings
    },
    canAddSummaryLine() {
      return !this.embedded && Boolean(this.field?.id && this.field?.from_field && this.field?.to_field)
    },
    /** Deterministic, so the block is findable rather than tracked in local state. */
    summaryBlockId() {
      return `${this.field?.id ?? 'computed'}-summary`
    },
    /**
     * Derived from the form, not from a click: a component-local flag reset
     * every time the panel was reopened, so a second click added a second
     * summary block to the form.
     */
    summaryLineAdded() {
      return (this.workingFormStore.content?.properties || [])
        .some((property) => property?.id === this.summaryBlockId)
    },
    /** Every field that holds an answer a formula could reference. */
    referenceableFields() {
      return (this.form?.properties || []).filter((property) => (
        property?.id
        && property.id !== this.field?.id
        && isReferenceableType(property.type)
      ))
    },
    referenceOptions() {
      return this.referenceableFields.map((property) => ({
        id: property.id,
        name: this.referenceName(property),
      }))
    },
    /**
     * The generator needs field types too: the model has to refuse a formula
     * over a text or date field rather than emit arithmetic that always
     * resolves to null.
     */
    aiReferenceOptions() {
      return this.referenceableFields.map((property) => ({
        id: property.id,
        name: property.name || this.$t('editor.field_options.computed.unnamed_field'),
        type: property.type,
      }))
    },
    referenceMenuItems() {
      return [this.referenceOptions.map((option) => ({
        label: option.name,
        onSelect: () => this.insertReference(option.id),
      }))]
    },
    /** Ids of every question the author gave a points table, in form order. */
    scoredFieldIds() {
      return scoredSelectFields(this.form?.properties).map((property) => property.id)
    },
    /**
     * Scored questions the formula does not read yet. Once it reads all of them
     * the button has nothing left to add, and offering a click that does
     * nothing reads as a broken button.
     */
    unsummedScoredFieldIds() {
      const referenced = new Set(this.formulaReferences)
      return this.scoredFieldIds.filter((id) => !referenced.has(id))
    },
    /**
     * The reachable total. An author writing "0-11 says this, 12-23 says that"
     * is otherwise guessing at both ends of their own questionnaire.
     */
    scoreRange() {
      return summedScoreRange(this.form?.properties, this.model)
    },
    scoreRangeHint() {
      return this.scoreRange ? this.$t('editor.field_options.computed.score_range_hint', this.scoreRange) : null
    },
    hasWholePointScores() {
      const sources = new Set(this.formulaReferences)
      return this.scoreRange
        && Number.isSafeInteger(this.scoreRange.min) && Number.isSafeInteger(this.scoreRange.max)
        && scoredSelectFields(this.form?.properties).filter(field => sources.has(field.id))
          .every(field => Object.values(optionScoresByLabel(field)).every(Number.isSafeInteger))
    },
    /**
     * Whether this total is a score total, which is the only thing result
     * bands can be cut against. The ladder itself lives in `ComputedScoreBands`.
     */
    canAddScoreBands() {
      if (this.embedded) return false
      if (!this.field?.id) return false
      // A range narrower than a point cannot be split into whole-point bands.
      return Boolean(this.hasWholePointScores) && this.scoreRange.max - this.scoreRange.min >= 1
    },
    needsManualScoreBands() {
      return !this.embedded && !this.hasWholePointScores
        && this.scoredFieldIds.some(id => this.formulaReferences.includes(id))
    },
    /**
     * Whether the hand-edited formula could go back to the builder unchanged.
     * Offering the return trip on an expression the builder would rewrite is
     * how an author loses the formula they just typed.
     */
    canReturnToBuilder() {
      return isBuildableFormula(this.model)
    },
    formulaReferences() {
      return extractFormulaReferences(this.model || '')
    },
    referenceNamesById() {
      return Object.fromEntries(this.referenceOptions.map((option) => [option.id, option.name]))
    },
    /** References the formula uses that match no field in this form. */
    unknownReferences() {
      const known = this.referenceNamesById
      return extractFormulaReferences(this.model)
        .filter((id) => id !== this.field?.id && !(id in known))
    },
    usesSelfReference() {
      return Boolean(this.field?.id) && extractFormulaReferences(this.model).includes(this.field.id)
    },
    /**
     * Non-blocking authoring problems. Each one produces a silently empty
     * field at fill time, which is impossible to diagnose from the form.
     */
    formulaWarnings() {
      const warnings = []
      const formula = (this.model || '').trim()

      if (formula === '') {
        warnings.push(this.$t('editor.field_options.computed.warning_no_formula'))
        return warnings
      }

      if (this.usesSelfReference) {
        warnings.push(this.$t('editor.field_options.computed.warning_self_reference'))
      } else if (hasComputedDependencyCycle(this.field?.id, this.form?.properties)) {
        warnings.push(this.$t('editor.field_options.computed.warning_cycle'))
      }

      if (this.unknownReferences.length) {
        warnings.push(this.$t('editor.field_options.computed.warning_unknown_reference', {
          references: this.unknownReferences.map((id) => `{${id}}`).join(', '),
        }))
      }

      // Only worth saying once the characters are legal; otherwise it just
      // repeats the inline parse error under the textarea.
      if (!this.parseErrorCode && !isEvaluableFormula(this.model)) {
        warnings.push(this.$t('editor.field_options.computed.warning_not_evaluable'))
      }

      return warnings
    },
  },
  methods: {
    referenceName(property) {
      const name = property.name || this.$t('editor.field_options.computed.unnamed_field')
      if (!this.embedded) return name
      const scope = this.form.entryFieldIds?.includes(property.id) ? 'entry' : 'form'
      return this.$t(`editor.field_options.computed.reference_${scope}`, { name })
    },
    onAiFormulaAccepted(completionId) {
      this.workingFormStore.trackAiCompletion(completionId)
    },

    /** The exact string this format/style pair renders, for the option rows. */
    durationExample(format, style) {
      const seconds = format === 'days_hours' ? PREVIEW_SECONDS_MULTI_DAY : PREVIEW_SECONDS
      return formatDuration(seconds, {
        format,
        style,
        hideZeroUnits: this.durationConfig.hideZeroUnits,
        locale: this.formLanguage,
      }) ?? ''
    },
    /**
     * The dropdown steals focus before its handler runs, so the caret has to
     * be captured on blur or the reference always lands at the end.
     */
    rememberCaret(event) {
      this.caretPosition = event?.target?.selectionStart ?? null
    },
    insertReference(fieldId) {
      this.insertAtCaret(`{${fieldId}}`)
    },
    /**
     * Appends the sum of every scored question. Already-referenced questions are
     * skipped so a second click cannot double-count one, and so an author who
     * adds a thirteenth question can click again to pick up only that one.
     */
    insertScoreSum() {
      const missing = this.unsummedScoredFieldIds
      if (missing.length === 0) return

      const sum = missing.map((id) => `{${id}}`).join(' + ')
      const hasExisting = (this.model || '').trim() !== ''

      this.insertAtCaret(hasExisting ? ` + ${sum}` : sum, { atEnd: hasExisting })
    },
    insertAtCaret(token, { atEnd = false } = {}) {
      const current = this.model || ''
      const at = atEnd || !Number.isInteger(this.caretPosition)
        ? current.length
        : Math.min(Math.max(this.caretPosition, 0), current.length)

      const next = current.slice(0, at) + token + current.slice(at)
      if (next.length > MAX_FORMULA_LENGTH) {
        this.insertionTooLong = true
        return
      }

      this.model = next
      this.caretPosition = at + token.length

      this.$nextTick(() => {
        const textarea = this.$refs.formulaTextarea
        if (!textarea) return
        textarea.focus()
        textarea.setSelectionRange(this.caretPosition, this.caretPosition)
      })
    },
    /**
     * Adopt a generated formula.
     *
     * The suggested name is applied only when the field is still unnamed, so a
     * regeneration cannot quietly rename a field the author already titled —
     * the name is what respondents see next to the result.
     */
    onFormulaGenerated({ formula, name }) {
      if (!formula) return

      this.model = formula
      this.caretPosition = formula.length

      // A generated expression is frequently something the builder cannot show
      // — parentheses, a VAT multiplier, a literal — so the panel follows the
      // formula to wherever it can honestly be edited.
      this.customFormula = !isBuildableFormula(formula)

      const currentName = (this.field?.name ?? '').trim()
      if (name && (currentName === '' || currentName === this.$t('editor.field_options.computed.unnamed_field'))) {
        this.field.name = name
      }
    },
    onModeChange(mode) {
      // Set the mode here rather than relying on the select having written it
      // first: the display-style default below is derived from it.
      this.field.mode = COMPUTED_MODES.includes(mode) ? mode : COMPUTED_MODE_NUMBER

      if (this.isDatePartMode) {
        this.field.date_part = DATE_PARTS.includes(this.field.date_part) ? this.field.date_part : 'month'
        this.field.date_field ||= this.calendarDateOptions[0]?.value ?? null
        this.applyDefaultDisplayStyle()
        this.dropStaleOvernightBehavior()
        this.syncFormula()
        return
      }

      if (this.field.mode === COMPUTED_MODE_TIME_DIFFERENCE) {
        // Seed the defaults onto the property so the client and the server
        // read the same configuration, including the authored negative copy.
        const defaults = defaultTimeDifferenceConfig(this.formLanguage)
        Object.entries(defaults).forEach(([key, value]) => {
          if (this.field[key] === undefined) this.field[key] = value
        })
        // Seeded from the first *pairable* run of fields rather than the first
        // two on the form: an hours-only field next to a dated one would
        // otherwise be pre-selected into a pair that can never compute.
        const pairable = this.firstPairableEndpoints()
        if (!this.field.from_field && pairable) {
          this.field.from_field = pairable[0].id
        }
        if (!this.field.to_field && pairable) {
          this.field.to_field = pairable[1].id
        }
        this.applyDefaultDisplayStyle()
        this.syncFormula()
        this.dropStaleOvernightBehavior()
        return
      }

      this.applyDefaultDisplayStyle()
      this.customFormula = (this.model || '').trim() !== '' && !isBuildableFormula(this.model)
      // Leaving time mode hides the negative-behavior select without clearing
      // it, so the option has to be dropped here or it would keep steering the
      // runtime from a panel the author can no longer see.
      this.dropStaleOvernightBehavior()
    },
    /**
     * The two modes want different defaults — a duration reads as a plain line,
     * a raw number keeps the box it has always rendered in — so the style
     * follows the mode rather than persisting from whatever the field used to
     * be. The selector sits right below, so an author who wants the other one
     * is one click away.
     */
    applyDefaultDisplayStyle() {
      this.field.display_style = resolveComputedDisplayStyle({
        ...this.field,
        display_style: undefined,
      })
    },
    /**
     * The first two date fields that share a scale, in form order. Returns null
     * when the form holds no computable pair — the mode is disabled in that
     * case, so the endpoints are simply left unset.
     */
    firstPairableEndpoints() {
      return firstPairableDateFields(this.dateFields)
    },
    onEndpointChange() {
      this.dropStaleOvernightBehavior()
      this.syncFormula()
    },
    /**
     * `overnight` is only offered for an hours-only pair in time mode. Both
     * can stop being true from somewhere this panel does not control:
     * re-pointing an endpoint at a dated field, or switching back to number
     * mode — which hides the select without clearing it. Left behind, the
     * runtime would keep adding a day to a value that never crosses midnight.
     * The server drops it on save for the same reason.
     */
    dropStaleOvernightBehavior() {
      if (this.field?.negative_behavior !== NEGATIVE_BEHAVIOR_OVERNIGHT) return
      if (this.isTimeMode && this.isClockPair) return
      this.field.negative_behavior = NEGATIVE_BEHAVIOR_TEXT
    },
    /**
     * Time mode is a guided front-end over the same `formula` key the engine
     * already evaluates, so the server path, the formula hash and the
     * submission integrity snapshot stay untouched.
     */
    syncFormula() {
      if (this.isDatePartMode) {
        this.field.formula = buildDatePartFormula(this.choiceForm.date_field, this.choiceForm.date_part)
        return
      }
      if (!this.isTimeMode) return
      this.field.formula = buildTimeDifferenceFormula(this.field.from_field, this.field.to_field)
    },
    switchToFormulaMode() {
      this.syncFormula()
      this.field.mode = COMPUTED_MODE_NUMBER
      this.customFormula = !isBuildableFormula(this.model)
      this.applyDefaultDisplayStyle()
      this.dropStaleOvernightBehavior()
      this.advancedOpen = false
    },
    /**
     * Inserts the sentence block the customer actually wants, already wired:
     * a mention of this field inside a sentence, shown only once the duration
     * resolves. Gating on the computed field rather than on both dates keeps
     * it to a single condition, and `date` has no `is_not_empty` operator.
     *
     * The block starts hidden — `show-block` reveals a hidden block; on an
     * already-visible one the action is a no-op and the line would render
     * before the respondent has answered anything.
     */
    addSummaryLine() {
      if (this.summaryLineAdded) return

      const mention = `<span mention="true" mention-field-id="${this.field.id}"`
        + ` mention-field-name="${this.escapeAttribute(this.field.name || '')}"`
        + ' mention-fallback="" contenteditable="false" class="mention-item">'
        + `${this.escapeText(this.field.name || '')}</span>`

      const block = {
        id: this.summaryBlockId,
        type: 'nf-text',
        name: this.$t('editor.field_options.computed.summary_block_name'),
        hidden: true,
        help_position: 'below_input',
        content: `<p>${this.escapeText(this.$t('editor.field_options.computed.summary_sentence'))} ${mention}</p>`,
        logic: {
          operatorIdentifier: 'and',
          conditions: {
            operatorIdentifier: 'and',
            children: [
              {
                identifier: this.field.id,
                value: {
                  operator: 'is_not_empty',
                  property_meta: {
                    id: this.field.id,
                    type: 'computed',
                  },
                  // The operator's only value (`open_filters.json`): the API
                  // refuses to save the form with anything else here.
                  value: true,
                },
              },
            ],
          },
          actions: ['show-block'],
        },
      }

      // Placed directly after the computed field rather than appended to the
      // end of the form, so the sentence sits where the author is looking.
      const properties = [...(this.workingFormStore.content?.properties || [])]
      const index = properties.findIndex((property) => property?.id === this.field.id)
      properties.splice(index === -1 ? properties.length : index + 1, 0, block)
      this.workingFormStore.setProperties(properties)
    },
    escapeAttribute(value) {
      return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
    },
    escapeText(value) {
      return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    },
  },
}
</script>

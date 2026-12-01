<template>
  <div v-if="content">
    <!-- Wraps so a date rule's third control never clips; see the value below. -->
    <div class="flex flex-wrap items-center gap-2">
      <!-- Operator Selection -->
      <USelectMenu
        v-model="content.operator"
        class="w-[100px]"
        :items="operators"
        value-key="value"
        :placeholder="$t('form_logic.operator_placeholder')"
        :aria-label="$t('form_logic.operator_placeholder')"
        size="sm"
        variant="outline"
        :search-input="false"
        @update:model-value="onOperatorSelected"
        :ui="{
          content: 'min-w-fit'
        }"
      />

      <!-- Value Input (if needed) -->
      <template v-if="needsInput">
        <!--
          A date rule is far more often "before the *other* date field" than
          "before a date I type now", so the choice between the two is surfaced
          as its own control rather than hidden behind an icon.
        -->
        <USelectMenu
          v-if="canReferenceField"
          :model-value="valueSource"
          class="w-[110px] shrink-0"
          :items="valueSourceOptions"
          value-key="value"
          :aria-label="$t('form_logic.value_source.label')"
          size="sm"
          variant="outline"
          :search-input="false"
          @update:model-value="setValueSource"
          :ui="{
            content: 'min-w-fit'
          }"
        />

        <USelectMenu
          v-if="isFieldReferenceSource"
          :model-value="referencedFieldId"
          class="flex-1 min-w-[150px]"
          :items="fieldReferenceOptions"
          value-key="value"
          :placeholder="$t('form_logic.field_reference_placeholder')"
          :aria-label="$t('form_logic.field_reference_placeholder')"
          size="sm"
          variant="outline"
          @update:model-value="setReferencedField"
          :ui="{
            content: 'min-w-fit max-w-[min(22rem,calc(100vw-2rem))]'
          }"
        />

        <!--
          Three controls do not fit the ~352px the query builder leaves for a
          rule's value, so the row wraps and the value takes the next line
          whole. Squeezing it instead would clip both `01/08/2026 09:30` and
          the field name — the two things the author actually reads. Without
          the source selector nothing wraps, which is every other condition.
        -->
        <component
          v-else
          v-bind="inputComponentData"
          :is="inputComponentData.component"
          v-model="content.value"
          :class="['flex-1', canReferenceField ? 'min-w-[150px]' : 'min-w-[120px]']"
          :name="conditionInputId"
          :placeholder="$t('form_logic.value_placeholder')"
          wrapper-class="my-0"
          margin-bottom=""
          @update:model-value="onValueInput"
        />
      </template>
    </div>
    <!--
      A time-difference field stores seconds, but the form shows it as "2 hours
      and 30 minutes". Without this hint an author writes "> 2" meaning two
      hours and silently gets a rule that fires after two seconds.
    -->
    <p
      v-if="needsInput && durationUnitHint"
      class="mt-1 text-xs text-ink-500"
    >
      {{ durationUnitHint }}
    </p>
    <!--
      A rule saved without its value is skipped at submit time. Say so here, or
      the author only finds out when a respondent hits a condition that never
      ran. Same shape as the computed-field authoring warnings.
    -->
    <p
      v-if="showIncompleteHint"
      class="mt-1 flex items-start gap-1.5 text-xs text-amber-700"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-20-solid"
        class="mt-0.5 size-4 shrink-0"
      />
      <span>{{ $t('form_logic.incomplete_rule_hint') }}</span>
    </p>
    <!--
      The referenced field can be deleted, or switched to hours-only / range,
      long after the rule was written. Both leave a rule that quietly never
      fires, so say so where the author can act on it.
    -->
    <p
      v-if="fieldReferenceWarning"
      class="mt-1 text-xs text-red-500"
    >
      {{ fieldReferenceWarning }}
    </p>
    <p
      v-else-if="fieldReferenceTimeHint"
      class="mt-1 text-xs text-ink-500"
    >
      {{ fieldReferenceTimeHint }}
    </p>
  </div>
</template>

<script>
import { defineAsyncComponent, useId } from 'vue'
import OpenFilters from "../../../../../data/open_filters.json"
import {
  getConditionInputComponent,
  getMentionFields,
} from '~/lib/forms/conditionInputConfig.js'
import { isTimeDifferenceField } from '~/lib/forms/computed/timeDifference.js'
import { repeaterConditionOperators } from '~/lib/forms/repeater-conditions.js'
import {
  buildFieldReferenceValue,
  dateFieldReferenceCandidates,
  hasTimeGranularityMismatch,
  isFieldReferenceValue,
  parseFieldReferenceId,
  supportsFieldReference,
} from '~/lib/forms/conditionFieldReference.js'

const VALUE_SOURCE_FIXED = 'value'
const VALUE_SOURCE_FIELD = 'field'

const hasValue = (value) => value !== undefined && value !== null && value !== ''

export default {
  setup() {
    return { conditionInputId: `condition-value-${useId()}` }
  },
  components: {
    DateInput: defineAsyncComponent(() => import('~/components/forms/heavy/DateInput.vue')),
    FileInput: defineAsyncComponent(() => import('~/components/forms/heavy/FileInput.vue')),
    MatrixInput: defineAsyncComponent(() => import('~/components/forms/heavy/MatrixInput.vue')),
    PhoneInput: defineAsyncComponent(() => import('~/components/forms/heavy/PhoneInput.vue')),
    MentionInput: defineAsyncComponent(() => import('~/components/forms/heavy/MentionInput.vue')),
  },
  props: {
    modelValue: { type: Object, required: false, default: null },
    customValidation: { type: Boolean, default: false },
  },

  emits: ['update:modelValue'],
  data() {
    const incoming = this.modelValue || {}

    return {
      content: this.modelValue ? { ...this.modelValue } : {},
      available_filters: OpenFilters,
      hasInput: false,
      // Only meaningful while the author has asked for a field comparison but
      // has not picked one yet — at every other moment the stored value is
      // authoritative, so this stays null and cannot go stale.
      valueSourceOverride: null,
      // A condition the author has just added arrives blank and is handed a
      // default operator by `refreshContent()`, so "no value yet" is this
      // component's own doing rather than an omission worth flagging. Read
      // here, before that first emit, because the query builder echoes the
      // emission straight back down as `modelValue` — by `mounted()` every
      // condition looks like it carries an author-chosen operator.
      authored: Boolean(incoming.operator) || hasValue(incoming.value),
    }
  },

  computed: {
    formProperties() {
      return []
    },
    /**
     * Logic compares the raw stored value, which for a time-difference field is
     * a count of seconds — not the "2 hours and 30 minutes" the respondent sees.
     */
    durationUnitHint() {
      if (!isTimeDifferenceField(this.property)) return null
      return this.$t('form_logic.duration_seconds_hint')
    },
    mentionFields() {
      return getMentionFields(this.formProperties, this.property)
    },
    fieldReferenceCandidates() {
      return dateFieldReferenceCandidates(this.formProperties, this.property)
    },
    /**
     * Hidden entirely when the form holds no other date field: an empty
     * "compare with a field" mode reads as a broken control. An already-written
     * reference keeps it visible even then, so the author always has a way back
     * to a fixed value.
     */
    canReferenceField() {
      if (!supportsFieldReference(this.property, this.content.operator)) return false
      if (isFieldReferenceValue(this.content.value)) return true
      return this.fieldReferenceCandidates.length > 0
    },
    valueSource() {
      if (isFieldReferenceValue(this.content.value)) return VALUE_SOURCE_FIELD
      return this.valueSourceOverride || VALUE_SOURCE_FIXED
    },
    isFieldReferenceSource() {
      return this.canReferenceField && this.valueSource === VALUE_SOURCE_FIELD
    },
    valueSourceOptions() {
      return [
        { value: VALUE_SOURCE_FIXED, label: this.$t('form_logic.value_source.fixed') },
        { value: VALUE_SOURCE_FIELD, label: this.$t('form_logic.value_source.field') },
      ]
    },
    fieldReferenceOptions() {
      return this.fieldReferenceCandidates.map(({ field, compatible, reason }) => {
        if (compatible) {
          return { value: field.id, label: field.name }
        }

        // Kept in the list but unselectable: an author who cannot find the
        // field they just created would read that as a bug, not as a rule.
        return {
          value: field.id,
          label: `${field.name} — ${this.$t(`form_logic.field_reference_reasons.${reason}`)}`,
          disabled: true,
        }
      })
    },
    referencedFieldId() {
      return parseFieldReferenceId(this.content.value)
    },
    referencedField() {
      if (!this.referencedFieldId) return null
      return this.fieldReferenceCandidates.find(({ field }) => field.id === this.referencedFieldId) || null
    },
    fieldReferenceWarning() {
      // A text or number condition holds mentions legitimately; only a date
      // rule is gated, so only a date rule can be left stranded.
      if (this.property.type !== 'date') return null
      if (!isFieldReferenceValue(this.content.value)) return null

      // The property itself can be switched to a range long after the rule was
      // written, and a range has no single value to compare against. The
      // affordance disappears with it, so without this the reference sits
      // invisibly inside an empty date picker and the rule silently never
      // fires. Changing the *operator* self-heals instead — `operatorChanged()`
      // clears the reference — so this is the switched-to-a-range case.
      if (!supportsFieldReference(this.property, this.content.operator)) {
        return this.$t('form_logic.field_reference_incompatible')
      }

      if (!this.referencedField) return this.$t('form_logic.field_reference_missing')
      if (!this.referencedField.compatible) return this.$t('form_logic.field_reference_incompatible')

      return null
    },
    /**
     * A plain date field resolves to that day at 00:00, so comparing it with a
     * date-and-time field is sound but easy to misread. Say it rather than
     * refuse the pairing.
     */
    fieldReferenceTimeHint() {
      if (!this.referencedField?.compatible) return null
      if (!hasTimeGranularityMismatch(this.property, this.referencedField.field)) return null
      return this.$t('form_logic.field_reference_time_hint')
    },
    // Return type of input, and props for that input
    inputComponentData() {
      const componentData = {
        component: getConditionInputComponent(this.property),
        name: this.property.id,
        required: true,
        size: 'xs',
        borderRadius: 'small',
        wrapperClass: 'm-0',
      }

      if (
        this.property.type === "phone_number" &&
        !this.property.use_simple_text_input
      ) {
        componentData.component = "PhoneInput"
      }

      if (["select", "multi_select"].includes(this.property.type)) {
        componentData.multiple = false
        componentData.options = this.property[this.property.type].options.map(
          (option) => {
            return {
              name: option.name,
              value: option.name,
            }
          },
        )
      } else if (this.property.type === "date") {
        // For date range operators, use number input instead of date input.
        // A regex is a pattern the author types, not a date: a calendar there
        // could only store a date string as the pattern.
        if (["at_least_x_days_ago", "at_least_x_days_from_now", "within_past_x_days", "within_next_x_days", "matches_regex", "does_not_match_regex"].includes(this.content.operator)) {
          componentData.component = "TextInput"
        } else {
          // The picker has to produce the same shape the field itself stores.
          // An hours-only field stores `09:30`, so a calendar here would write
          // a full ISO datetime and every `before`/`after` against it would be
          // decided by `'0' < '2'` instead of by the clock.
          componentData.timeOnly = this.property.time_only === true
          componentData.withTime = this.property.with_time === true
          componentData.timeFormat = this.property.time_format || '24'
        }
      } else if (this.property.type === "checkbox") {
        componentData.label = this.property.name
      }
      else if (this.property.type === "matrix"){
        componentData.rows = this.property.rows
        componentData.columns = this.property.columns
      }

      if (componentData.component === 'MentionInput') {
        componentData.mentions = this.mentionFields
      }

      return componentData
    },
    operators() {
      const allowed = this.property.repeater_reference
        ? new Set(repeaterConditionOperators(this.property))
        : null
      return Object.entries(this.available_filters[this.property.type].comparators)
        .filter(([key]) => !allowed || allowed.has(key))
        .filter(([_, value]) => this.customValidation || (!this.customValidation && !value.custom_validation_only))
        .map(([filterKey]) => {
          return {
            value: filterKey,
            label: this.optionFilterNames(filterKey),
          }
        })
    },
    needsInput() {
      const operator = this.selectedOperator()
      if (!operator) {
        return false
      }
      
      // If operator has no format and no expected_type, it means it doesn't need input
      if (!operator.format && !operator.expected_type) {
        return false
      }

      if (
        operator.expected_type === "boolean" &&
        operator.format?.type === "enum" &&
        operator.format.values.length === 1
      ) {
        return false
      } else if (
        operator.expected_type === "object" &&
        operator.format?.type === "empty" &&
        operator.format.values === "{}"
      ) {
        return false
      }

      return true
    },
    /**
     * A condition the author never finished is skipped when the form is
     * submitted (see `hasCompleteConditions` in
     * `lib/forms/FormLogicConditionChecker.js`), so flag it while it can still
     * be fixed.
     */
    isIncomplete() {
      if (!this.content.operator) return true
      if (!this.needsInput) return false

      return !hasValue(this.content.value)
    },
    /**
     * Warn about a rule the author left unfinished, never about the blank one
     * they have only just added: that scolds them for a mistake they have not
     * made yet, and drops a two-line warning into the row the moment the logic
     * editor opens.
     */
    showIncompleteHint() {
      return this.authored && this.isIncomplete
    },
  },

  watch: {
    modelValue() {
      this.refreshContent()
    },
    "content.operator": function (val) {
      if (val) {
        this.operatorChanged()
      }
    },
  },

  mounted() {
    this.refreshContent()
  },

  methods: {
    castContent(content) {
      if (isFieldReferenceValue(content.value)) {
        return content
      }

      const operator = this.selectedOperator()
      if (
        (["number", "rating", "scale", "slider", "computed"].includes(this.property.type) ||
          operator?.expected_type === "number") &&
        content.value
      ) {
        content.value = Number(content.value)
      }

      if (operator && operator.expected_type === "boolean") {
        content.value = Boolean(content.value)
      }

      return content
    },
    /**
     * Choosing an operator is the author writing the rule, so from here a
     * missing value is genuinely theirs to fix and worth flagging.
     */
    onOperatorSelected() {
      this.authored = true
      this.operatorChanged()
    },
    /**
     * Only a real value counts as authoring: several of the inputs normalise
     * and emit once as they mount, and treating that as intent would put the
     * warning straight back on open.
     */
    onValueInput(value) {
      if (hasValue(value)) {
        this.authored = true
      }
      this.emitInput()
    },
    operatorChanged() {
      if (!this.content.operator) {
        return
      }

      const operator = this.selectedOperator()
      const operatorFormat = operator.format

      if (
        operator.expected_type === "boolean" &&
        operatorFormat.type === "enum" &&
        operatorFormat.values.length === 1
      ) {
        this.content.value = operator.format.values[0]
      } else if (
        operator.expected_type === "object" &&
        operatorFormat.type === "empty" &&
        operatorFormat.values === "{}"
      ) {
        this.content.value = {}
      } else if (
        this.property.type !== 'matrix' && 
        (typeof this.content.value === 'boolean' || 
        typeof this.content.value === 'object')
      ) {
        this.content.value = null
      }

      // `within_past_x_days` and friends take a *number of days*. Left in
      // place, a field reference would be handed to that numeric input and
      // compared as text against a day count.
      if (
        this.property.type === 'date' &&
        !supportsFieldReference(this.property, this.content.operator)
      ) {
        if (isFieldReferenceValue(this.content.value)) {
          this.content.value = null
        }
        this.valueSourceOverride = null
      }

      this.emitInput()
    },
    setValueSource(source) {
      this.authored = true
      this.valueSourceOverride = source
      // Switching source always starts from an empty value: a picked date is
      // not a field, and a field is not a date.
      if (this.content.value !== null && this.content.value !== undefined) {
        this.content.value = null
      }
      this.emitInput()
    },
    setReferencedField(fieldId) {
      this.authored = true
      const candidate = this.fieldReferenceCandidates.find(
        ({ field, compatible }) => compatible && field.id === fieldId,
      )
      this.content.value = candidate ? buildFieldReferenceValue(candidate.field) : null
      this.emitInput()
    },
    selectedOperator() {
      if (!this.content.operator) {
        return null
      }
      return this.available_filters[this.property.type].comparators[
        this.content.operator
      ]
    },
    optionFilterNames(key) {
      const translationKey = `form_logic.comparators.${key}`
      const translated = this.$t(translationKey)

      if (translated && translated !== translationKey) {
        return translated
      }

      return key
        .split("_")
        .map(function (item) {
          return item.charAt(0).toUpperCase() + item.substring(1)
        })
        .join(" ")
    },
    emitInput() {
      this.$emit("update:modelValue", this.castContent(this.content))
    },
    refreshContent() {
      const modelValue = this.modelValue ? { ...this.modelValue } : {}
      
      // Migrate legacy checkbox operators
      if (this.property.type === 'checkbox') {
        if (modelValue?.operator === 'equals') {
          modelValue.operator = 'is_checked'
        } else if (modelValue?.operator === 'does_not_equal') {
          modelValue.operator = 'is_not_checked'
        }
      }

      this.content = {
        operator: this.operators[0]?.value,
        ...modelValue,
        property_meta: {
          id: this.property.id,
          type: this.property.type,
        },
      }

      // The query builder rebuilds the rule and hands it straight back down, so
      // the component re-enters here reading its own emission. Clearing the
      // override unconditionally would snap the source dropdown back to "fixed
      // value" the instant the author chose "form field", so it is only cleared
      // when the incoming value contradicts it. An empty value is ambiguous —
      // the author asked for a field and has not picked one yet — so it stands.
      if (
        this.content.value !== null &&
        this.content.value !== undefined &&
        this.content.value !== '' &&
        !isFieldReferenceValue(this.content.value)
      ) {
        this.valueSourceOverride = null
      }
    },
  },
}
</script>

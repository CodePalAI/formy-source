<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <!--
      The label above points here. A group is one question answered across
      several entries, which is what `group` describes; without it the label
      would reference a plain div and the required state would have nowhere to
      live but the individual cells.
    -->
    <div
      :id="inputId"
      ref="groupEl"
      role="group"
      tabindex="-1"
      :aria-labelledby="label ? labelId : undefined"
      :aria-describedby="describedBy"
      :aria-invalid="ariaInvalid"
      :class="ui.container({ class: props.ui?.slots?.container })"
    >
      <div
        v-if="hasOverflow"
        :class="ui.navigation({ class: props.ui?.slots?.navigation })"
      >
        <button
          type="button"
          :aria-disabled="previousEntryIndex < 0"
          :aria-controls="listId"
          :class="ui.navigationButton({ class: props.ui?.slots?.navigationButton })"
          @click="revealEntry(previousEntryIndex)"
        >
          <UIcon
            name="i-heroicons-chevron-left-20-solid"
            class="size-4 shrink-0"
            :class="{ 'rotate-180': listIsRtl }"
            aria-hidden="true"
          />
          {{ t('forms.repeaterInput.previous_item') }}
        </button>
        <button
          type="button"
          :aria-disabled="nextEntryIndex < 0"
          :aria-controls="listId"
          :class="ui.navigationButton({ class: props.ui?.slots?.navigationButton })"
          @click="revealEntry(nextEntryIndex)"
        >
          {{ t('forms.repeaterInput.next_item') }}
          <UIcon
            name="i-heroicons-chevron-right-20-solid"
            class="size-4 shrink-0"
            :class="{ 'rotate-180': listIsRtl }"
            aria-hidden="true"
          />
        </button>
      </div>
      <div
        :id="listId"
        ref="listEl"
        role="region"
        :aria-label="t('forms.repeaterInput.items_region', { name: label || entryLabel })"
        :aria-describedby="hasOverflow ? scrollHintId : undefined"
        :tabindex="hasOverflow ? 0 : undefined"
        :class="ui.list({ class: props.ui?.slots?.list })"
        @keydown="scrollWithKeyboard"
        @scroll.passive="updateOverflow"
      >
        <div
          v-for="(entry, index) in entries"
          :key="entryKeys[index]"
          role="group"
          tabindex="-1"
          :aria-label="entryAriaLabel(index)"
          :class="ui.entry({ class: props.ui?.slots?.entry, hasError: entryHasError(index) })"
        >
          <div :class="ui.entryHeader({ class: props.ui?.slots?.entryHeader })">
            <span :class="ui.entryLabel({ class: props.ui?.slots?.entryLabel })">
              {{ entryName(index) }}
            </span>

            <button
              v-if="canRemove || canClearEntry(index)"
              type="button"
              :disabled="disabled || readOnly"
              :aria-label="t('forms.repeaterInput.remove_aria', { entry: entryName(index) })"
              :class="ui.removeButton({ class: props.ui?.slots?.removeButton })"
              @click="removeEntry(index)"
            >
              <UIcon
                name="i-heroicons-x-mark-20-solid"
                class="size-5"
                aria-hidden="true"
              />
            </button>
          </div>

          <div :class="ui.entryFields({ class: props.ui?.slots?.entryFields })">
            <template
              v-for="field in visibleChildFields(index)"
              :key="field.id"
            >
              <input-wrapper
                v-if="field.type === 'computed'"
                :name="cellName(index, field)"
                :label="childLabel(field)"
                :form="cellForm"
                :help="field.help || null"
                :hide-field-name="false"
                :uppercase-labels="false"
                :theme="theme"
                :size="size"
                :data-repeater-computed="`${index}-${field.id}`"
              >
                <output
                  :id="cellName(index, field)"
                  :aria-labelledby="`${cellName(index, field)}-label`"
                  :dir="computedDisplay(index, field).dir"
                  :class="ui.computedValue({ class: props.ui?.slots?.computedValue, computedStyle: resolveComputedDisplayStyle(field) })"
                >{{ computedText(index, field) }}</output>
              </input-wrapper>
              <component
                :is="childComponent(field)"
                v-else
                :name="cellName(index, field)"
                :form="cellForm"
                :label="childLabel(field)"
                :placeholder="field.placeholder || null"
                :help="field.help || null"
                :required="!!field.required && entryNeedsAnswer(index) && !disabled && !readOnly && !field.hidden"
                :disabled="disabled || readOnly || !!field.hidden"
                :theme="theme"
                :size="size"
                :border-radius="borderRadius"
                :color="color"
                :is-dark="isDark"
                :locale="locale"
                :data-repeater-cell="`${index}-${field.id}`"
                v-bind="childProps(field)"
              />
            </template>
          </div>
          <p
            v-if="!visibleChildFields(index).length"
            :class="ui.hint({ class: props.ui?.slots?.hint })"
          >
            {{ t('forms.repeaterInput.no_applicable_fields') }}
          </p>
        </div>
      </div>

      <p
        v-if="hasOverflow"
        :id="scrollHintId"
        :class="ui.hint({ class: props.ui?.slots?.hint })"
      >
        {{ t('forms.repeaterInput.scroll_hint') }}
      </p>

      <div :class="ui.footer({ class: props.ui?.slots?.footer })">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            :disabled="disabled || readOnly || atMaximum"
            :class="ui.addButton({ class: props.ui?.slots?.addButton })"
            @click="addEntry"
          >
            <UIcon
              name="i-heroicons-plus-20-solid"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ addLabel }}
          </button>

          <!--
            Removing a filled entry throws away typed data with one click, so
            it is offered back rather than confirmed away in advance. A
            confirmation on every removal would punish the far more common case
            of clearing a row the respondent added by accident.
          -->
          <button
            v-if="undoable"
            type="button"
            :class="ui.undo({ class: props.ui?.slots?.undo })"
            @click="undoRemove"
          >
            <UIcon
              name="i-heroicons-arrow-uturn-left-20-solid"
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {{ t('forms.repeaterInput.undo') }}
          </button>

          <span
            v-else-if="atMaximum"
            :class="ui.hint({ class: props.ui?.slots?.hint })"
          >
            {{ t('forms.repeaterInput.at_maximum', { max: config.maxEntries }) }}
          </span>
        </div>

        <!--
          Neutral while filling. Being partway through splitting an amount is
          not something the respondent has done wrong, and a group painted red
          before anyone finishes typing reads as a broken form. The refusal, if
          there is one, belongs to the submit.
        -->
        <p
          v-if="showTotal"
          :id="totalId"
          :class="[
            ui.total({ class: props.ui?.slots?.total }),
            overAllocated ? ui.totalOver({ class: props.ui?.slots?.totalOver }) : ''
          ]"
        >
          <template v-if="pendingTotal">
            {{ totalLabel }}: {{ t('forms.repeaterInput.pending_calculation') }}
          </template>
          <template v-else-if="expectedTotalValue === null">
            {{ totalLabel }}:
            <span :class="ui.totalValue({ class: props.ui?.slots?.totalValue })">{{ formattedTotal }}</span>
          </template>
          <template v-else>
            {{ t('forms.repeaterInput.allocated', { sum: formattedTotal, expected: formattedExpectedTotal }) }}
            <span
              v-if="remaining > 0"
              :class="ui.totalValue({ class: props.ui?.slots?.totalValue })"
            >{{ t('forms.repeaterInput.remaining', { remaining: formatRemainder(remaining) }) }}</span>
            <span
              v-else-if="remaining < 0"
              :class="ui.totalValue({ class: props.ui?.slots?.totalValue })"
            >{{ t('forms.repeaterInput.over', { over: formatRemainder(-remaining) }) }}</span>
          </template>
        </p>
      </div>

      <!--
        Adding and removing entries changes the form under a screen-reader
        user with no other signal that anything happened: focus moves into a
        new field whose surroundings they cannot see.
      -->
      <p
        class="sr-only"
        aria-live="polite"
      >
        {{ liveMessage }}
      </p>
    </div>
  </input-wrapper>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { inputProps, useFormInput } from '../useFormInput.js'
import TextInput from '../core/TextInput.vue'
import SelectInput from '../core/SelectInput.vue'
import CheckboxInput from '../core/CheckboxInput.vue'
import DateInput from './DateInput.vue'
import PhoneInput from './PhoneInput.vue'
import { repeaterInputTheme } from '~/lib/forms/themes/repeater-input.theme.js'
import {
  blankRepeaterEntry,
  isRepeaterEntryEmpty,
  repeaterConfig,
  repeaterEntriesSum,
  repeaterTotalState
} from '~/lib/forms/repeater.js'
import { repeaterChildComponent, repeaterChildProps } from '~/lib/forms/repeater-child-props.js'
import { markStoredRepeaterEntries, resolveRepeaterEntryStates } from '~/lib/forms/repeater-computed.js'
import { repeaterReadFields } from '~/lib/forms/repeaterAnswer.js'
import { resolveComputedDisplay, resolveComputedDisplayStyle } from '~/lib/forms/computed/timeDifference.js'

const props = defineProps({
  ...inputProps,
  /** The group definition, as stored on the form. */
  field: { type: Object, required: true },
  /** Resolved value of the field this group's total must equal, if any. */
  expectedTotal: { type: [Number, String], default: null },
  /** Mirrors the workspace gate `BlockRenderer` applies to top-level selects. */
  selectOptionImagesEnabled: { type: Boolean, default: false },
  formProperties: { type: Array, default: () => [] },
  referenceValues: { type: Object, default: () => ({}) },
  showHiddenFields: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false }
})

const emit = defineEmits(['update:modelValue', 'focus', 'blur'])

const {
  compVal,
  inputWrapperProps,
  ui,
  ariaInvalid,
  ariaDescribedBy,
  requiredWord,
  inputId,
  labelId,
  resolvedForm
} = useFormInput(props, { emit }, { variants: repeaterInputTheme })

const { t } = useI18n()

const config = computed(() => repeaterConfig(props.field))
const childFields = computed(() => props.readOnly ? repeaterReadFields(props.field, null) : config.value.fields)
const visibleChildFields = (index) => {
  if (props.readOnly) return childFields.value.filter(field => !field.hidden || props.showHiddenFields)
  const state = entryStates.value[index]
  const ids = props.showHiddenFields ? state?.activeIds : state?.visibleIds
  return childFields.value.filter(field => ids?.includes(field.id))
}
const childLabel = (field) => (field.name || '') + (field.hidden ? ` (${t('forms.hidden_field')})` : '')

const entries = computed(() => (Array.isArray(compVal.value) ? compVal.value : []))
const entryStates = computed(() => props.readOnly ? [] : resolveRepeaterEntryStates(
  props.field, entries.value, props.formProperties, props.referenceValues,
))
const displayEntries = computed(() => props.readOnly ? entries.value : entryStates.value.map(state => state.values))
const computedDisplay = (index, field) => resolveComputedDisplay(
  field, displayEntries.value[index]?.[field.id], { locale: props.locale },
)
const computedText = (index, field) => {
  const value = displayEntries.value[index]?.[field.id]
  const text = computedDisplay(index, field).text
  return value === null || value === undefined ? (text || t('forms.repeaterInput.pending_calculation')) : text
}
const entryNeedsAnswer = (index) => (
  requiredEntryIndices.value.has(index) || !isRepeaterEntryEmpty(displayEntries.value[index], props.field)
)

/**
 * Identity for `v-for`, independent of position.
 *
 * Keying by index makes Vue reuse the DOM node when an entry is removed from
 * the middle, so the input the respondent was typing in keeps its transient
 * state (an open dropdown, a partial date) while the value underneath it
 * changes to the next entry's. Keying by content is worse: two identical
 * allocations are a legitimate answer.
 */
let keySeed = 0
const entryKeys = ref([])

const syncKeys = () => {
  while (entryKeys.value.length < entries.value.length) {
    entryKeys.value.push(`entry-${keySeed++}`)
  }
  if (entryKeys.value.length > entries.value.length) {
    entryKeys.value.splice(entries.value.length)
  }
}

const setEntries = (next) => {
  compVal.value = next
}

watch(entries, (value) => {
  if (props.readOnly) return
  const marked = markStoredRepeaterEntries(props.field, value)
  if (marked.some((entry, index) => entry !== value[index])) setEntries(marked)
}, { immediate: true })

const addLabel = computed(() => config.value.addLabel || t('forms.repeaterInput.add'))

const entryLabel = computed(() => config.value.entryLabel || t('forms.repeaterInput.entry'))

const entryName = (index) => `${entryLabel.value} ${index + 1}`

/**
 * Any filled entries satisfy the minimum, not only the first physical rows.
 * An optional list has no minimum until the respondent starts answering it.
 */
const requiredEntryIndices = computed(() => {
  const filled = displayEntries.value.flatMap((entry, index) => isRepeaterEntryEmpty(entry, props.field) ? [] : [index])
  const minimum = props.required ? Math.max(config.value.minEntries, 1) : (filled.length ? config.value.minEntries : 0)
  const indices = new Set(filled.slice(0, minimum))
  for (let index = 0; indices.size < minimum && index < entries.value.length; index++) indices.add(index)
  return indices
})

/**
 * `aria-required` is only valid on widget roles — not on `group` — so a
 * required group cannot say so on its own container. It says it on the entries
 * that actually have to be filled, which is also more precise: with a minimum
 * of one, the second entry a respondent adds is genuinely optional.
 */
const entryAriaLabel = (index) => (
  requiredEntryIndices.value.has(index) && requiredWord.value
    ? `${entryName(index)}, ${requiredWord.value}`
    : entryName(index)
)

const atMaximum = computed(() => entries.value.length >= config.value.maxEntries)

/**
 * The last entry stays when it is the only one the group is allowed to have.
 *
 * Removing it would leave the respondent looking at an add button with no
 * indication of what they are adding, and on a required group they would have
 * to press it again to get back to where they started.
 */
const canRemove = computed(() => !props.disabled && !props.readOnly && entries.value.length > Math.max(config.value.minEntries, 1))
const canClearEntry = (index) => !props.disabled && !props.readOnly && !props.required
  && !isRepeaterEntryEmpty(entries.value[index], props.field)

/**
 * Children write into the form object by path, which is what lines a nested
 * error (`allocations.1.amount`) up with the cell that caused it.
 *
 * Used standalone -- `v-model` and no surrounding form, as in a preview -- no
 * such object exists, so one is kept locally and its mutations forwarded.
 * Without this the children would each fall back to private state and the
 * group would render correctly while collecting nothing.
 *
 * Deliberately without an `errors` key: its presence is what tells a child it
 * is inside a validating form, and a local shim validates nothing.
 */
const localForm = reactive({})

const cellForm = computed(() => resolvedForm.value ?? localForm)

watch(
  () => compVal.value,
  (value) => {
    if (resolvedForm.value) return
    localForm[props.name] = value
  },
  { immediate: true }
)

watch(
  () => localForm[props.name],
  (value) => {
    if (resolvedForm.value) return
    emit('update:modelValue', value)
  },
  { deep: true }
)

/**
 * `allocations.1.amount` — the same path the server reports errors at, so a
 * failed submit marks the exact cell rather than the whole group.
 */
const cellName = (index, field) => `${props.name}.${index}.${field.id}`

const entryHasError = (index) => {
  const errors = resolvedForm.value?.errors
  if (!errors) return false
  const prefix = `${props.name}.${index}.`
  return visibleChildFields(index).some(field => errors.has(`${prefix}${field.id}`))
}

watch(entryStates, (states) => {
  const errors = resolvedForm.value?.errors
  if (props.readOnly || !errors?.clear) return
  states.forEach((state, index) => {
    for (const field of childFields.value) {
      const path = cellName(index, field)
      if (field.show_when && !state.activeIds.includes(field.id) && errors.has?.(path)) errors.clear(path)
    }
  })
}, { immediate: true })

const componentsByName = {
  TextInput,
  SelectInput,
  CheckboxInput,
  DateInput,
  PhoneInput
}

const childComponent = (field) => componentsByName[repeaterChildComponent(field)] || TextInput

const childProps = (field) => ({
  ...repeaterChildProps(field, { selectOptionImagesEnabled: props.selectOptionImagesEnabled }),
  ...(field.type === 'select' && !props.required ? { clearable: true } : {})
})

const liveMessage = ref('')

const addEntry = () => {
  if (props.disabled || props.readOnly || atMaximum.value) return

  const next = [...entries.value, blankRepeaterEntry(props.field)]
  setEntries(next)
  pendingRemoval.value = null
  liveMessage.value = t('forms.repeaterInput.added_announcement', { entry: entryName(next.length - 1) })

  // Focus follows the action. Without it the respondent presses "add", the
  // page grows somewhere below their eyes, and they have to hunt for where to
  // type next — which on a phone means the new entry is off-screen entirely.
  nextTick().then(() => focusCell(next.length - 1))
}

const groupEl = ref(null)
const listEl = ref(null)
const hasOverflow = ref(false)
const previousEntryIndex = ref(-1)
const nextEntryIndex = ref(-1)
const listIsRtl = ref(false)
const listId = computed(() => `${inputId.value}-items`)
const scrollHintId = computed(() => `${inputId.value}-scroll-hint`)

function scrollBounds(list) {
  const bounds = list.getBoundingClientRect()
  const style = getComputedStyle(list)
  return {
    left: bounds.left + (parseFloat(style.paddingLeft) || 0),
    right: bounds.right - (parseFloat(style.paddingRight) || 0),
    rtl: style.direction === 'rtl'
  }
}

function updateOverflow() {
  const list = listEl.value
  hasOverflow.value = !!list && list.scrollWidth > list.clientWidth + 1
  if (!hasOverflow.value) {
    previousEntryIndex.value = -1
    nextEntryIndex.value = -1
    return
  }
  const { left, right, rtl } = scrollBounds(list)
  const entries = Array.from(list.children).map(entry => entry.getBoundingClientRect())
  listIsRtl.value = rtl
  nextEntryIndex.value = entries.findIndex(entry => rtl ? entry.left < left - 1 : entry.right > right + 1)
  previousEntryIndex.value = entries.reduce((previous, entry, index) => (
    rtl ? entry.right > right + 1 : entry.left < left - 1
  ) ? index : previous, -1)
}

function revealEntry(index) {
  const list = listEl.value
  const entry = list?.children[index]
  if (!entry) {
    updateOverflow()
    return
  }
  const bounds = scrollBounds(list)
  const target = entry.getBoundingClientRect()
  list.scrollBy({ left: bounds.rtl ? target.right - bounds.right : target.left - bounds.left, behavior: 'auto' })
  liveMessage.value = t('forms.repeaterInput.showing_announcement', { entry: entryName(index) })
  updateOverflow()
}
useResizeObserver(listEl, updateOverflow)
watch(() => entries.value.length, () => nextTick().then(updateOverflow), { immediate: true })

function scrollWithKeyboard(event) {
  if (event.target !== listEl.value || !hasOverflow.value) return
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const list = listEl.value
  if (event.key === 'Home' || event.key === 'End') {
    const rtl = getComputedStyle(list).direction === 'rtl'
    list.scrollTo({ left: event.key === 'Home' ? 0 : list.scrollWidth * (rtl ? -1 : 1) })
    return
  }
  list.scrollBy({ left: list.clientWidth * 0.8 * (event.key === 'ArrowLeft' ? -1 : 1) })
}

/**
 * Scoped to this group's own element. Two groups on one page carry the same
 * `data-repeater-cell` values, so a document-wide lookup would move focus into
 * whichever one happens to come first in the DOM.
 */
const focusCell = (index) => {
  const selector = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
  const hosts = Array.from(groupEl.value?.querySelectorAll(`[data-repeater-cell^="${index}-"]`) || [])
  const target = hosts.map(host => ({
    host,
    control: host.matches(selector) ? host : host.querySelector(selector)
  })).find(candidate => candidate.control)
  const entry = listEl.value?.children[index]
  const focusTarget = target?.control || entry
  const scrollTarget = target?.host || entry
  focusTarget?.focus?.({ preventScroll: true })
  scrollTarget?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}

/** The entry and position of the last removal, offered back as an undo. */
const pendingRemoval = ref(null)
const replacementReused = computed(() => pendingRemoval.value?.replace
  && !isRepeaterEntryEmpty(entries.value[pendingRemoval.value.index], props.field))
watch(replacementReused, (reused) => {
  if (reused) pendingRemoval.value = null
})

const undoable = computed(() => !props.disabled && !props.readOnly && !replacementReused.value && pendingRemoval.value !== null
  && (pendingRemoval.value.replace || !atMaximum.value))

function clearGroupErrors() {
  const errors = resolvedForm.value?.errors
  if (!errors?.all || !errors?.clear) return
  for (const path of Object.keys(errors.all())) {
    if (path === props.name || path.startsWith(`${props.name}.`)) errors.clear(path)
  }
}

const removeEntry = (index) => {
  if (!canRemove.value && !canClearEntry(index)) return

  const removed = entries.value[index]
  const replace = !canRemove.value
  const next = [...entries.value]

  // Keep the minimum blank controls visible, but let an optional answer be
  // removed completely, including archived cells that no longer have inputs.
  if (replace) {
    next[index] = blankRepeaterEntry(props.field)
    entryKeys.value[index] = `entry-${keySeed++}`
  } else {
    next.splice(index, 1)
    entryKeys.value.splice(index, 1)
  }
  setEntries(next)
  clearGroupErrors()

  // Only a filled entry is worth offering back. Undoing the removal of a blank
  // row restores nothing and leaves a button on screen that does nothing
  // useful.
  pendingRemoval.value = isRepeaterEntryEmpty(removed, props.field) ? null : { entry: removed, index, replace }
  liveMessage.value = t('forms.repeaterInput.removed_announcement', { entry: entryName(index) })
  nextTick().then(() => focusCell(Math.min(index, next.length - 1)))
}

const undoRemove = () => {
  const pending = pendingRemoval.value
  if (!pending || !undoable.value) return

  const next = [...entries.value]
  const at = Math.min(pending.index, next.length)
  next.splice(at, pending.replace ? 1 : 0, pending.entry)

  entryKeys.value.splice(at, pending.replace ? 1 : 0, `entry-${keySeed++}`)
  setEntries(next)
  clearGroupErrors()
  pendingRemoval.value = null
  liveMessage.value = t('forms.repeaterInput.restored_announcement', { entry: entryName(at) })
  nextTick().then(() => focusCell(at))
}

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(String(value).replace(/\s/g, ''))
  return Number.isFinite(parsed) ? parsed : null
}

const totalFieldDefinition = computed(
  () => childFields.value.find(field => field.id === config.value.totalField) || null
)

const showTotal = computed(() => !!config.value.totalField && !!totalFieldDefinition.value)

const pendingTotal = computed(() => totalFieldDefinition.value?.type === 'computed' && displayEntries.value.some(
  (entry, index) => !isRepeaterEntryEmpty(entry, props.field)
    && (props.readOnly || entryStates.value[index]?.activeIds.includes(config.value.totalField))
    && entry?.[config.value.totalField] == null,
))

const totalLabel = computed(() => config.value.totalLabel || t('forms.repeaterInput.total'))

const decimals = computed(() => {
  const configured = Number.parseInt(totalFieldDefinition.value?.decimal_places, 10)
  return Number.isFinite(configured) ? Math.min(Math.max(configured, 0), 6) : 2
})

const runningTotal = computed(
  () => (showTotal.value ? repeaterEntriesSum(displayEntries.value, config.value.totalField) : 0)
)

const formatAmount = (value, places = null) => new Intl.NumberFormat(props.locale || 'he-IL', {
  minimumFractionDigits: places ?? decimals.value,
  maximumFractionDigits: places ?? decimals.value
}).format(value)

const formattedTotal = computed(() => formatAmount(runningTotal.value))

const expectedTotalValue = computed(() => toNumber(props.expectedTotal))

const formattedExpectedTotal = computed(
  () => (expectedTotalValue.value === null ? '' : formatAmount(expectedTotalValue.value))
)

/**
 * Decided on exact decimals, by the same rule the server applies.
 *
 * Rounding this to the displayed precision instead is what makes the hint lie:
 * lines of 100.004, 100.004 and 99.99 against a target of 300 round to a
 * remainder of 0.00, so the form shows nothing outstanding and the server then
 * refuses the submission over the 0.002 the form said was not there. Someone
 * reconciling an invoice cannot be told they are balanced and be wrong.
 */
const totalState = computed(
  () => (showTotal.value && !pendingTotal.value
    ? repeaterTotalState(displayEntries.value, config.value.totalField, props.expectedTotal)
    : null)
)

const remaining = computed(() => totalState.value?.remaining ?? 0)

const overAllocated = computed(() => totalState.value?.over === true)

/**
 * A shortfall too small for the column's own precision is still a shortfall,
 * and printing it as "0.00" restates the lie in the sentence meant to correct
 * it. Show as many places as it takes for the number to be visible.
 */
const formatRemainder = (value) => {
  for (let places = decimals.value; places < 6; places += 1) {
    if (Math.abs(value) >= 0.5 / 10 ** places) return formatAmount(value, places)
  }

  return formatAmount(value, 6)
}

const totalId = computed(() => `${inputId.value}-total`)

/**
 * The progress line is part of what the group is asking for, so a screen
 * reader should reach it from the group rather than only by wandering past the
 * last entry.
 */
const describedBy = computed(() => {
  const ids = ariaDescribedBy.value ? [ariaDescribedBy.value] : []
  if (showTotal.value) ids.push(totalId.value)
  return ids.join(' ') || null
})

/**
 * Open on the minimum number of entries, so a group that requires one is not
 * an empty area with a button under it. Runs on mount and whenever the value
 * is cleared — a reset, or navigating back to a page whose answers were wiped.
 */
watch(
  () => [entries.value.length, childFields.value.length],
  () => {
    syncKeys()

    if (props.disabled || props.readOnly) return

    const wanted = Math.max(config.value.minEntries, 1)
    if (entries.value.length < wanted) {
      const next = [...entries.value]
      while (next.length < wanted) next.push(blankRepeaterEntry(props.field))
      setEntries(next)
    }
  },
  { immediate: true }
)
</script>

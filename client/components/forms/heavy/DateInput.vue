<template>
  <InputWrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <!--
      The box is a <div>, not the trigger button.

      The clear "×" is a button, and it used to live inside the trigger button —
      a button nested in a button, which the HTML spec forbids (a button may not
      contain interactive content) and which axe reports as
      `nested-interactive`. Keyboard focus and the accessibility tree both
      become ambiguous: assistive technology is told about one control where
      there are two.

      Splitting them means the field's border, background and focus ring move to
      the wrapper, so `focus-within` reproduces what `focus-visible` on the
      trigger used to do — and it now lights up for the clear button too, which
      is the correct behaviour and was missing before.
    -->
    <div
      class="overflow-hidden focus-within:ring-2 focus-within:ring-form/100 focus-within:border-transparent"
      :class="ui.input({ class: props.ui?.slots?.input, isOpen: pickerOpen })"
    >
      <div class="flex items-stretch min-w-0">
        <UPopover
          v-model:open="pickerOpen"
          arrow
          :disabled="props.disabled"
          :content="{ side: 'bottom', align: 'center' }"
        >
          <button
            :id="inputId"
            ref="triggerButton"
            type="button"
            class="grow min-w-0 flex items-center gap-x-2 focus:outline-none"
            :class="ui.inner({ class: props.ui?.slots?.inner })"
            :disabled="props.disabled"
            :aria-expanded="pickerOpen"
            :aria-haspopup="true"
            :aria-label="triggerAriaLabel"
            :aria-invalid="ariaInvalid"
            :aria-describedby="ariaDescribedBy"
            @keydown="handleTriggerKeydown"
          >
            <Icon
              :name="props.timeOnly ? 'heroicons:clock-20-solid' : 'heroicons:calendar-20-solid'"
              class="w-4 h-4 shrink-0"
              dynamic
            />
            <div class="grow truncate overflow-hidden flex items-center">
              <p
                v-if="formattedDatePreview"
                class="grow truncate"
              >
                <!--
                  The formatted value is a run of numeric atoms
                  ("06/08/2026 00:05", or a range). Left to the paragraph's RTL
                  direction the bidi algorithm reorders those runs and the time
                  appears before the date, so the value is isolated as LTR while
                  the paragraph itself stays RTL-aligned.
                -->
                <span dir="ltr">{{ formattedDatePreview }}</span>
              </p>
              <p
                v-else
                class="text-transparent"
              >
                -
              </p>
            </div>
          </button>

          <template #content>
            <div ref="datePickerContainer">
              <ClockTimePicker
                v-if="props.timeOnly"
            ref="clockPicker"
            v-model="fromDate"
            :time-format="props.timeFormat"
            :color="props.color"
            :is-dark="props.isDark"
            @close="closePicker"
          />
          <DatePicker
            ref="datePicker"
            class="rounded-md"
            v-else-if="isDateRange"
            v-model.range="modeledValue"
            :mode="pickerMode"
            :is24hr="props.timeFormat == '24'"
            is-required
            borderless
            :min-date="minDate"
            :max-date="maxDate"
            :is-dark="props.isDark"
            color="form"
            :locale="props.locale"
            @update:model-value="updateModelValue"
            :style="datePickerStyles"
          />
          <DatePicker
            ref="datePicker"
            class="rounded-md"
            v-else
            v-model="modeledValue"
            :mode="pickerMode"
            :is24hr="props.timeFormat == '24'"
            is-required
            borderless
            :min-date="minDate"
            :max-date="maxDate"
            :is-dark="props.isDark"
            color="form"
            :locale="props.locale"
            @update:model-value="updateModelValue"
            :style="datePickerStyles"
          />
            </div>
          </template>
        </UPopover>

        <button
          v-if="fromDate && !props.disabled"
          type="button"
          :class="ui.clearButton({ class: props.ui?.slots?.clearButton })"
          :aria-label="props.timeOnly ? $t('forms.dateInput.clearTime') : $t('forms.dateInput.clearDate')"
          @click.prevent="clear()"
          @keydown="handleClearKeydown"
        >
          <Icon
            name="heroicons:x-mark-20-solid"
            class="w-5 h-5 text-neutral-500"
            width="2em"
            dynamic
          />
        </button>
      </div>
    </div>

    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>
  </InputWrapper>
</template>

<script setup>
import { inputProps, useFormInput } from '../useFormInput.js'
import { getCurrentInstance, nextTick } from 'vue'
import { DatePicker } from 'v-calendar'
import 'v-calendar/dist/style.css'
import { format, startOfDay, endOfDay } from 'date-fns'
import he from 'date-fns/locale/he/index.js'
import { tailwindcssPaletteGenerator } from '~/lib/colors.js'
import { dateInputTheme } from '~/lib/forms/themes/date-input.theme.js'
import { formatTimeOnlyValue, timeOnlyValueToDate } from '~/lib/forms/time-only.js'
import { FORM_DATE_FORMAT, resolveTimeFormat } from '~/lib/forms/date-format.js'
import ClockTimePicker from './ClockTimePicker.vue'

const props = defineProps({
  ...inputProps,
  withTime: { type: Boolean, default: false },
  timeOnly: { type: Boolean, default: false },
  dateRange: { type: Boolean, default: false },
  disablePastDates: { type: Boolean, default: false },
  disableFutureDates: { type: Boolean, default: false },
  timeFormat: { type: String, default: '24' },
  outputDateFormat: { type: String, default: 'yyyy-MM-dd\'T\'HH:mm:ssXXX' },
  isDark: { type: Boolean, default: false }
})

const {
  ui,
  compVal,
  inputWrapperProps,
  ariaInvalid,
  ariaDescribedBy,
  inputId,
  fieldAriaLabel
} = useFormInput(props, getCurrentInstance(), {
  variants: dateInputTheme
})
const { t } = useI18n()
const fromDate = ref(null)
const toDate = ref(null)
const triggerButton = ref(null)
const datePicker = ref(null)
const clockPicker = ref(null)
const datePickerContainer = ref(null)
const pickerOpen = ref(false)
let meridiemObserver = null

/**
 * v-calendar renders its meridiem `<option>`s as literal "AM"/"PM" regardless of
 * locale, so a Hebrew form needs them relabelled. Only Hebrew forms do: `en` is
 * a supported form language, and rewriting there would put Hebrew labels in an
 * English picker. Gate on the 12-hour format too, since a 24-hour picker has no
 * meridiem select at all — that keeps the MutationObserver off entirely for the
 * common case.
 */
const MERIDIEM_LABELS = { AM: 'לפנה״צ', PM: 'אחה״צ' }

const needsMeridiemLocalization = computed(() =>
  String(props.timeFormat) === '12' && /^he\b/i.test(String(props.locale || ''))
)

const localizeMeridiemOptions = (pickerElement) => {
  pickerElement.querySelectorAll('option').forEach((option) => {
    const label = MERIDIEM_LABELS[option.textContent]
    if (label) option.textContent = label
  })
}

const observeMeridiemOptions = () => {
  if (!needsMeridiemLocalization.value) return
  nextTick(() => {
    const pickerElement = datePickerContainer.value
    if (!(pickerElement instanceof HTMLElement)) return

    localizeMeridiemOptions(pickerElement)
    meridiemObserver?.disconnect()
    meridiemObserver = new MutationObserver(() => localizeMeridiemOptions(pickerElement))
    meridiemObserver.observe(pickerElement, { childList: true, subtree: true })
  })
}

const stopObservingMeridiemOptions = () => {
  meridiemObserver?.disconnect()
  meridiemObserver = null
}

const twColors = computed(() => {
  return tailwindcssPaletteGenerator(props.color).primary
})

const datePickerStyles = computed(() => {
  if (!twColors.value) {
    return {}
  }
  const styles = {}
  for (const shade in twColors.value) {
    styles[`--vc-accent-${shade}`] = twColors.value[shade]
  }
  return styles
})

// An hours-only field never carries a range, even if a legacy field still has
// `date_range` stored on it - the clock picker only ever produces one value.
const isDateRange = computed(() => props.dateRange && !props.timeOnly)

const modeledValue = computed({
  get () {
    return isDateRange.value ? { start: fromDate.value, end: toDate.value } : fromDate.value
  },
  set (value) {
    if (isDateRange.value) {
      fromDate.value = value?.start ? format(value.start, props.outputDateFormat) : null
      toDate.value = value?.end ? format(value.end, props.outputDateFormat) : null
    } else {
      fromDate.value = value ? format(value, props.outputDateFormat) : null
    }
  }
})

const pickerMode = computed(() => (props.withTime ? 'dateTime' : 'date'))

const triggerAriaLabel = computed(() => {
  if (props.timeOnly) {
    return fieldAriaLabel(formattedDatePreview.value
      ? t('forms.dateInput.selectedTimeAria', { time: formattedDatePreview.value })
      : t('forms.dateInput.selectTime'), true)
  }
  return fieldAriaLabel(formattedDatePreview.value
    ? t('forms.dateInput.selectedDateAria', { date: formattedDatePreview.value })
    : t('forms.dateInput.selectDate'), true)
})

const updateModelValue = () => {
  if (!props.withTime && !props.timeOnly && !isDateRange.value && modeledValue.value) {
    pickerOpen.value = false
    // Return focus to trigger button after selection
    returnFocusToTrigger()
  }
}


const minDate = computed(() => {
  if (props.disablePastDates && !props.timeOnly) {
    return startOfDay(new Date())
  }
  return undefined
})
const maxDate = computed(() => {
  if (props.disableFutureDates && !props.timeOnly) {
    return endOfDay(new Date())
  }
  return undefined
})
// Mirrors the bound value into the picker's local state. Written to be
// idempotent so it can safely run on every external change (including clears)
// without ping-ponging with the fromDate/toDate watchers below.
const handleCompValChange = () => {
  const value = compVal.value

  if (!value) {
    if (fromDate.value !== null) fromDate.value = null
    if (toDate.value !== null) toDate.value = null
    return
  }

  if (Array.isArray(value)) {
    const nextFrom = value[0] ?? null
    const nextTo = value[1] ?? null
    if (fromDate.value !== nextFrom) fromDate.value = nextFrom
    if (toDate.value !== nextTo) toDate.value = nextTo
    return
  }

  if (fromDate.value !== value) fromDate.value = value
}

const setInputColor = () => {
  if (triggerButton.value) {
    triggerButton.value.style.setProperty('--tw-ring-color', props.color)
  }
}

const clear = () => {
  fromDate.value = null
  toDate.value = null
  pickerOpen.value = false
  // Return focus to trigger button after clearing
  returnFocusToTrigger()
}

// Focus management helpers
const returnFocusToTrigger = () => {
  nextTick(() => {
    triggerButton.value?.focus()
  })
}

const focusDatePicker = () => {
  if (props.timeOnly) {
    nextTick(() => clockPicker.value?.focus())
    return
  }
  // Give v-calendar a moment to render before focusing
  setTimeout(() => {
    // Look for the date picker in the DOM using a more generic approach
    const popoverElement = document.querySelector('[data-headlessui-state], .vc-container')
    if (popoverElement) {
      // Look for the first focusable element within the date picker
      const focusable = popoverElement.querySelector('button:not([disabled]), .vc-day:not([disabled]), .vc-nav-arrow, [tabindex="0"]')
      if (focusable) {
        focusable.focus()
      }
    }
  }, 50)
}

const closePicker = () => {
  pickerOpen.value = false
  returnFocusToTrigger()
}

const handleTriggerKeydown = (event) => {
  if (props.disabled) return

  switch (event.key) {
    case 'Escape':
      if (pickerOpen.value) {
        event.preventDefault()
        pickerOpen.value = false
      }
      break
    case 'Enter':
    case ' ':
      if (!pickerOpen.value) {
        event.preventDefault()
        pickerOpen.value = true
      }
      break
    case 'Backspace':
    case 'Delete':
      if (fromDate.value && !pickerOpen.value) {
        event.preventDefault()
        clear()
      }
      break
  }
}

const handleClearKeydown = (event) => {
  if (props.disabled) return

  switch (event.key) {
    case 'Enter':
    case ' ':
      event.preventDefault()
      clear()
      break
  }
}

// Global keydown handler for when picker is open
const handleGlobalKeydown = (event) => {
  if (!pickerOpen.value || props.disabled) return

  if (event.key === 'Escape') {
    event.preventDefault()
    pickerOpen.value = false
    returnFocusToTrigger()
  }
  // Let v-calendar handle Tab and other keys naturally
}

const formattedDate = (value) => {
  if (props.timeOnly) {
    return formatTimeOnlyValue(value, props.timeFormat)
  }
  if (props.withTime) {
    try {
      const timeFormat = ` ${resolveTimeFormat(props.timeFormat)}`
      return format(new Date(value), FORM_DATE_FORMAT + timeFormat, { locale: he })
    } catch {
      console.error('Error formatting date')
      return ''
    }
  }
  try {
    return format(new Date(value), FORM_DATE_FORMAT, { locale: he })
  } catch {
    return ''
  }
}

const formattedDatePreview = computed(() => {
  if (!fromDate.value) return ''
  if (isDateRange.value) {
    if (!toDate.value) return formattedDate(fromDate.value)
    // " - " between the two dates is bidi-neutral; the template renders this
    // value inside `<span dir="ltr">`, which keeps the range start-to-end.
    return `${formattedDate(fromDate.value)} - ${formattedDate(toDate.value)}`
  }
  return formattedDate(fromDate.value)
})

watch(() => props.color, () => {
  setInputColor()
}, { immediate: true })

watch(() => isDateRange.value, () => {
  fromDate.value = null
  toDate.value = null
}, { immediate: true })

/**
 * Whether a bound value is something the given mode can actually represent:
 * hours-only stores a bare `HH:mm`, the calendar stores a timestamp. The
 * hours-only check runs first in both directions — `new Date('14:37')` is
 * accepted by some engines, so asking "is it a date?" would call a stored time
 * a valid date.
 */
const canModeRepresent = (value, timeOnly) => {
  if (value === null || value === undefined || value === '') return false
  if (Array.isArray(value)) return !timeOnly && value.some(Boolean)
  if (timeOnlyValueToDate(value) !== null) return timeOnly
  return !timeOnly && !Number.isNaN(new Date(value).getTime())
}

// A stored date is meaningless once the field switches to hours-only (and the
// reverse), so drop whatever the new mode cannot represent rather than showing
// a half-valid preview.
//
// Anything it *can* represent has to survive. The editor re-prefills the field
// as the toggle flips — `prefill_today` means "prefill with the current time"
// in hours-only mode — and that write usually lands before the new prop does.
// Clearing unconditionally published `null` straight over the fresh prefill, so
// the field went blank and stayed blank: flipping the toggle again just cleared
// again, and only toggling the prefill itself off and on recovered it.
watch(() => props.timeOnly, (val, oldVal) => {
  if (oldVal === undefined || val === oldVal) return

  if (canModeRepresent(compVal.value, val)) {
    // Re-derive the picker's local state: the value may have been published
    // before this watcher ran, leaving `fromDate` on the outgoing mode's shape.
    handleCompValChange()
    return
  }

  fromDate.value = null
  toDate.value = null
})

// Publishes the local picker state back to the bound value. Assigning whole
// values (instead of mutating the array in place) keeps the parent model in
// sync, and collapsing an empty range to `null` keeps "required" validation
// and the prefill bookkeeping honest.
const publishCompVal = () => {
  if (!isDateRange.value) {
    const next = fromDate.value ?? null
    if (compVal.value !== next) compVal.value = next
    return
  }

  if (fromDate.value === null && toDate.value === null) {
    if (compVal.value != null) compVal.value = null
    return
  }

  const next = [fromDate.value ?? null, toDate.value ?? null]
  const current = Array.isArray(compVal.value) ? compVal.value : null
  if (!current || current[0] !== next[0] || current[1] !== next[1]) {
    compVal.value = next
  }
}

watch(() => fromDate.value, publishCompVal, { immediate: false })

watch(() => toDate.value, publishCompVal, { immediate: false })

// Follow every external value change, not just the first one: the editor
// preview (and URL/logic-driven prefills) can set *and clear* the value after
// mount, and the previous `if (!oldVal)` guard left the displayed date stale.
watch(() => compVal.value, () => {
  handleCompValChange()
}, { immediate: false })

// Watch picker open state to manage global event listeners and focus
watch(pickerOpen, (isOpen) => {
  if (isOpen) {
    document.addEventListener('keydown', handleGlobalKeydown)
    if (!props.timeOnly) observeMeridiemOptions()
    // Focus the date picker when it opens
    focusDatePicker()
  } else {
    document.removeEventListener('keydown', handleGlobalKeydown)
    stopObservingMeridiemOptions()
  }
})

onMounted(() => {
  handleCompValChange()
  setInputColor()
})

onUnmounted(() => {
  // Clean up global event listener
  document.removeEventListener('keydown', handleGlobalKeydown)
  stopObservingMeridiemOptions()
})
</script>

<style>
.vc-title {
  padding: 0px 4px;
  border-radius: 4px;
}

.vc-title:focus, .vc-title:hover {
  background: var(--vc-header-arrow-hover-bg) !important;
}

:dir(rtl) .vc-arrow svg,
:dir(rtl) .vc-nav-arrow svg {
  transform: scaleX(-1);
}

/* v-calendar lays the time controls out as an `inline-flex` row whose DOM
 * order is [clock icon, hours, ":", minutes, meridiem]. Inside the RTL app
 * shell that row is reversed, so 07:16 renders as "16:07" — the minutes end up
 * where a reader expects the hours. Clock time is written left-to-right in
 * every locale, so pin the control row itself to LTR and let the surrounding
 * calendar stay RTL. */
:dir(rtl) .vc-time-select-group {
  direction: ltr;
}

/* The time header is a flex row (weekday, month, day, year) spaced with
 * physical `margin-left`. RTL reverses it into year-day-month-weekday and
 * drops every gap on the trailing side, which is why the weekday and month
 * collide. Re-order to the Hebrew reading order (weekday, day, month, year)
 * and space it with logical margins. */
:dir(rtl) .vc-time-header > .vc-time-weekday {
  order: 0;
}

:dir(rtl) .vc-time-header > .vc-time-day {
  order: 1;
  margin-left: 0;
  margin-inline-start: 4px;
}

:dir(rtl) .vc-time-header > .vc-time-month {
  order: 2;
  margin-left: 0;
  margin-inline-start: 8px;
}

:dir(rtl) .vc-time-header > .vc-time-year {
  order: 3;
  margin-left: 0;
  margin-inline-start: 8px;
}
</style>
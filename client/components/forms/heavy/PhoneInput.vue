<template>
  <input-wrapper
    v-bind="inputWrapperProps"
  >
    <template #label>
      <slot name="label" />
    </template>

    <div
      ref="phoneInputContainer"
      :name="name"
      :style="inputStyle"
      dir="ltr"
      class="grid items-stretch w-full"
      :class="gridColumnsClass"
    >
      <v-select
        class="min-w-0"
        v-model="selectedCountryCode"
        :input-class="countrySelectInputClass"
        :data="countries"
        :disabled="disabled || countries.length===1"
        :searchable="true"
        :search-keys="['name', 'search_name', 'code', 'dial_code']"
        :option-key="'code'"
        :color="color"
        :has-error="hasError"
        :theme="resolvedTheme"
        :size="resolvedSize"
        :border-radius="resolvedBorderRadius"
        :popover-width="width"
        popover-align="left"
        :ui="{ container: countrySelectContainerClass }"
        :placeholder="$t('forms.phoneInput.selectCountry')"
        :uppercase-labels="true"
        @update:model-value="onChangeCountryCode"
      >
        <template #option="props">
          <div class="flex items-center gap-2 max-w-full">
            <country-flag
              size="normal"
              class="-mt-[9px]! rounded"
              :country="props.option.code"
            />
            <span class="truncate" :class="ui.option({ class: props.ui?.slots?.option })">{{ props.option.name }}</span>
            <span class="text-gray-500 whitespace-nowrap" dir="ltr" :class="ui.option({ class: props.ui?.slots?.option })">{{ props.option.dial_code && props.option.dial_code.startsWith('+') ? props.option.dial_code : '+' + props.option.dial_code }}</span>
          </div>
        </template>
        <template #selected="props">
          <div
            class="flex items-center gap-2 w-full overflow-hidden pe-1"
            :class="[ui.selectedMaxHeight({ class: props.ui?.slots?.selectedMaxHeight }), ui.selected({ class: props.ui?.slots?.selected })]"
          >
            <!-- In a narrow column there is not enough room for the dial code
                 *and* a readable number, so the flag carries the country on
                 its own. The dial code is still announced to screen readers
                 and is still visible in the open list. -->
            <span
              class="whitespace-nowrap shrink-0"
              :class="[showDialCode ? '' : 'sr-only', ui.selected({ class: props.ui?.slots?.selected })]"
            >{{ props.option.dial_code && props.option.dial_code.startsWith('+') ? props.option.dial_code : '+' + props.option.dial_code }}</span>
            <country-flag
              :size="countryFlagSize"
              class="rounded-lg! ms-auto shrink-0"
              :class="ui.flag({ class: props.ui?.slots?.flag })"
              :country="props.option.code"
            />
          </div>
        </template>
      </v-select>
      <div
        v-if="resolvedTheme === 'minimal' && !isStacked"
        :class="ui.separator({ class: props.ui?.slots?.separator })"
        class="w-0 self-stretch"
        aria-hidden="true"
      />
      <input
        v-model="inputVal"
        :id="inputId"
        type="text"
        dir="ltr"
        inputmode="tel"
        autocomplete="tel-national"
        autocapitalize="none"
        class="w-full min-w-0"
        :class="[numberInputClass, placeholderClass, ui.input({ class: props.ui?.slots?.input })]"
        :disabled="disabled?true:null"
        :placeholder="placeholder"
        :style="inputStyle"
        :required="required ? true : null"
        :aria-label="phoneFieldAriaLabel"
        :aria-invalid="ariaInvalid"
        :aria-describedby="ariaDescribedBy"
        @input="onInput"
        @keydown.enter="onEnterPress"
      >
    </div>

    <template #help>
      <slot name="help" />
    </template>

    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script setup>
import { inputProps, useFormInput } from '../useFormInput.js'
import countryCodes from '~/data/country_codes.json'
import CountryFlag from './CountryFlag.vue'
import parsePhoneNumber from 'libphonenumber-js'
import { phoneInputTheme } from '~/lib/forms/themes/phone-input.theme.js'
import { useElementSize } from '@vueuse/core'
import { localizeCountryOptions } from '~/lib/i18n/display-names.js'
import {
  isPhoneStacked,
  showPhoneDialCode,
  phoneGridColumnsClass,
  phoneCountrySelectClass,
  phoneCountrySelectInputClass,
  phoneNumberInputClass,
  phonePlaceholderClass
} from '~/lib/forms/phone-input-layout.js'

// Emits
const emit = defineEmits(['update:modelValue', 'focus', 'blur', 'input-filled'])

// Props
const props = defineProps({
  ...inputProps,
  canOnlyCountry: { type: Boolean, default: false },
  unavailableCountries: { type: Array, default: () => [] },
  preventEnter: { type: Boolean, default: true }
})

// Composables
const { compVal, hasError, resolvedSize, resolvedTheme, resolvedBorderRadius, inputStyle, inputWrapperProps, ui, ariaInvalid, ariaDescribedBy, inputId } = useFormInput(props, { emit }, {
  variants: phoneInputTheme
})
const { locale, t } = useI18n()

// Reactive data
const selectedCountryCode = ref(null)
const inputVal = ref(null)
const localizedCountryCodes = localizeCountryOptions(countryCodes)

// Computed properties
const countries = computed(() => {
  return localizedCountryCodes.filter((item) => {
    return !props.unavailableCountries.includes(item.code)
  })
})

const phoneInputContainer = ref(null)
const { width } = useElementSize(phoneInputContainer)

// A phone field placed in a narrow column cannot hold a country selector *and*
// a readable number side by side. The rules live in one place so they can be
// tested against real widths — see phone-input-layout.js for the measurements.
const isStacked = computed(() => isPhoneStacked(width.value))
const showDialCode = computed(() => showPhoneDialCode(width.value))
const gridColumnsClass = computed(() => phoneGridColumnsClass(width.value, resolvedTheme.value))
// `ui` is a computed (see useFormInput), so it needs `.value` here. The
// template auto-unwraps it, which is why every other reference in this file
// reads `ui.slot(...)` — in <script setup> that silently yields undefined and
// throws `ui.countrySelectWidth is not a function` on the first render.
const countrySelectContainerClass = computed(() => phoneCountrySelectClass(width.value, ui.value.countrySelectWidth()))
const countrySelectInputClass = computed(() => phoneCountrySelectInputClass(width.value, resolvedTheme.value))
const numberInputClass = computed(() => phoneNumberInputClass(width.value))
const placeholderClass = computed(() => phonePlaceholderClass(props.placeholder))

const countryFlagSize = computed(() => {
  const size = resolvedSize.value
  return (size === 'xs' || size === 'sm') ? 'small' : 'normal'
})

// InputLabel renders <label :for="id || name">, but that id belongs to the
// grid container <div> wrapping the country select and the number field. A
// <div> is not a labelable element, so the number input itself ends up with no
// accessible name at all (axe: critical `label`). The container id is also the
// scroll-to-error target, so it stays put and the input gets an explicit name.
const phoneFieldAriaLabel = computed(() => {
  const fromLabel = typeof props.label === 'string' ? props.label.trim() : ''
  if (fromLabel) return fromLabel

  const fromPlaceholder = typeof props.placeholder === 'string' ? props.placeholder.trim() : ''
  if (fromPlaceholder) return fromPlaceholder

  return t('forms.phoneInput.phoneNumber')
})

const defaultCountryCode = computed(() => {
  const normalizedLocale = String(locale.value || props.locale || '').toLowerCase()
  return normalizedLocale.startsWith('he') ? 'IL' : 'US'
})

// Methods
const getCountryBy = (code = defaultCountryCode.value, type = 'code') => {
  if (!code) code = defaultCountryCode.value || 'US'
  return countries.value.find((item) => {
    return item[type] === code
  }) ?? null
}

const onInput = (event) => {
  inputVal.value = event?.target?.value.replace(/[^0-9]/g, '')
}

const onEnterPress = (event) => {
  if (props.preventEnter) {
    event.preventDefault()
  }
  emit('input-filled')
  return false
}

const onChangeCountryCode = () => {
  if (!selectedCountryCode.value && countries.value.length > 0) {
    selectedCountryCode.value = countries.value[0]
  }
  if (props.canOnlyCountry && (inputVal.value === null || inputVal.value === '' || !inputVal.value)) {
    compVal.value = selectedCountryCode.value.code + selectedCountryCode.value.dial_code
  }
}

const initState = () => {
  // A form that resets its data hands back `undefined`, not just `null`.
  if (typeof compVal.value !== 'string' || !compVal.value) {
    return
  }
  if (!compVal.value.startsWith('+')) {
    // If the user already selected a country, don't override it with inference
    if (!selectedCountryCode.value) {
      selectedCountryCode.value = getCountryBy(compVal.value.substring(2, 0))
    }
  }

  // Parse only the dial part (strip ISO code prefix like "US")
  let toParse = compVal.value
  if (!toParse.startsWith('+')) {
    const plusIndex = toParse.indexOf('+')
    if (plusIndex >= 0) {
      toParse = toParse.substring(plusIndex)
    }
  }
  const phoneObj = parsePhoneNumber(toParse)
  if (phoneObj !== undefined && phoneObj) {
    if (phoneObj.country !== undefined && phoneObj.country) {
      // Sync selection to parsed country when different or not set
      if (!selectedCountryCode.value || selectedCountryCode.value.code !== phoneObj.country) {
        selectedCountryCode.value = getCountryBy(phoneObj.country)
      }
    }
    inputVal.value = phoneObj.nationalNumber
  }
}

// Watchers
watch(inputVal, (val) => {
  if (!selectedCountryCode.value) return
  
  if (val && val.startsWith('0')) {
    val = val.substring(1)
  }
  if (props.canOnlyCountry) {
    compVal.value = (val) ? selectedCountryCode.value.code + selectedCountryCode.value.dial_code + val : selectedCountryCode.value.code + selectedCountryCode.value.dial_code
  } else {
    compVal.value = (val) ? selectedCountryCode.value.code + selectedCountryCode.value.dial_code + val : null
  }
})

watch(() => compVal.value, () => {
  initState()
})

watch(selectedCountryCode, (newVal, oldVal) => {
  if (compVal.value && newVal && oldVal) {
    compVal.value = compVal.value.replace(oldVal.code + oldVal.dial_code, newVal.code + newVal.dial_code)
  }
})

// Lifecycle
onMounted(() => {
  if (compVal.value) {
    initState()
  }
  if (!selectedCountryCode.value) {
    selectedCountryCode.value = getCountryBy()
  }
  if (!selectedCountryCode.value || countries.value.length === 1) {
    selectedCountryCode.value = countries.value[0]
  }
})
</script>
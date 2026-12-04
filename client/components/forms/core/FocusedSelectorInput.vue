<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <div
      ref="root"
      :id="inputId"
      :style="optionStyle"
      :class="[
        variantSlots.container({ class: props.ui?.slots?.container }),
        {'grid grid-cols-1 sm:grid-cols-2 gap-2': optionDisplayMode === 'image_only'}
      ]"
      role="listbox"
      :aria-label="props.label || props.name"
      :aria-multiselectable="multiple ? 'true' : 'false'"
      :aria-required="required ? 'true' : undefined"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedBy"
      :aria-disabled="disabled ? 'true' : undefined"
      :tabindex="disabled ? -1 : 0"
      @keydown.capture="onKeydown"
    >
      <!--
        Presentational, because `role="option"` has to be owned by the listbox.
        This wrapper only carries layout classes, but an element with no role
        between the two breaks that ownership, and a screen reader stops
        reporting which choice this is out of how many.
      -->
      <div
        v-for="(option, idx) in resolvedOptions"
        :key="option[optionKey]"
        role="presentation"
        :class="optionClasses(option)"
      >
        <button
          type="button"
          :class="buttonClasses(isSelected(option), disabled || option.disabled)"
          :aria-selected="isSelected(option) ? 'true' : 'false'"
          :tabindex="-1"
          :disabled="disabled || option.disabled"
          @click="selectOption(option, false)"
          @focus="focusedIdx = idx"
          @keydown.stop
          role="option"
        >
          <!-- Label (A, B, C, etc.) -->
          <span :class="labelClasses(isSelected(option))">
            {{ getOptionLabel(idx) }}
          </span>

          <!-- Image (if enabled) -->
          <div v-if="hasImages && !option.isOtherOption" class="relative shrink-0" :class="optionDisplayMode === 'image_only' ? 'flex-1 flex justify-center' : 'me-3'">
            <img
              v-if="option.image"
              :src="option.image"
              :alt="getOptionName(option)"
              :class="imageSizeClass"
              class="rounded object-cover"
            >
            <div
              v-else
              :class="[imageSizeClass, 'bg-neutral-200 dark:bg-neutral-700 rounded flex items-center justify-center']"
              aria-hidden="true"
            >
              <Icon name="heroicons:photo" class="w-4 h-4 text-neutral-400" />
            </div>
          </div>

          <!-- Option text -->
          <span v-if="optionDisplayMode !== 'image_only'" :class="textClasses()">
            {{ getOptionName(option) }}
          </span>

          <!-- Checkmark for selected state -->
          <Icon
            name="heroicons:check-20-solid"
            :class="checkmarkClasses(option)"
          />
        </button>
      </div>
    </div>

    <!--
      Below the grid rather than inside a card: the cards are a keyboard-driven
      listbox with single-letter shortcuts, and a text box among them would
      swallow every shortcut the moment it took focus.
    -->
    <input
      v-if="isOtherSelected"
      ref="otherInput"
      :value="otherText"
      type="text"
      :dir="otherTextDir"
      :name="`${name}_other_text`"
      :disabled="disabled"
      :placeholder="otherPlaceholder || $t('forms.select.other_placeholder')"
      :aria-label="otherLabel"
      class="mt-2 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-neutral-700 focus:ring-2 focus:outline-hidden dark:border-neutral-600 dark:bg-notion-dark-light dark:text-neutral-300"
      @keydown.stop
      @input="setOtherText($event.target.value)"
    >

    <template #help>
      <slot name="help" />
    </template>

    <template 
      v-if="multiple && (minSelection || maxSelection)"
      #bottom_after_help
    >
      <small class="text-xs text-neutral-500 dark:text-neutral-400 mt-1 block">
        <span v-if="minSelection && maxSelection">
          {{ $t('forms.flat_select.selected_count_range', { count: selectedCount, min: minSelection, max: maxSelection }) }}
        </span>
        <span v-else-if="minSelection">
          {{ $t('forms.flat_select.selected_count_min', { count: selectedCount, min: minSelection }) }}
        </span>
        <span v-else-if="maxSelection">
          {{ $t('forms.flat_select.selected_count_max', { count: selectedCount, max: maxSelection }) }}
        </span>
      </small>
    </template>

    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script setup>
import { onBeforeUnmount } from 'vue'
import { inputProps, useFormInput } from '../useFormInput.js'
import { tv } from 'tailwind-variants'
import { focusedSelectorInputTheme } from '~/lib/forms/themes/focused-selector-input.theme.js'
import { getChoiceNavigationIndex } from '~/lib/forms/choice-navigation.js'

/**
 * FocusedSelectorInput.vue
 *
 * A form input component for focused mode with one option per line and keyboard shortcuts.
 * Integrates with the form system using InputWrapper and useFormInput.
 *
 * Props:
 *  - options: Array<{ name, label, disabled?, letter? }>
 *  - multiple: Boolean (default: false)
 *  - optionKey: String (default: 'name')
 *  - clearable: Boolean (default: false)
 *
 * Features:
 *  - Keyboard shortcuts (A, B, C, etc. to select options)
 *  - Custom letter shortcuts via option.letter property
 *  - Arrow keys navigation
 *  - Enter/Space to select focused option OR skip/confirm if no option focused
 *  - Emits 'input-filled' in single selection mode after animation
 *  - Emits 'input-filled' when Enter pressed without focus (skip or confirm)
 *  - Multiple selection mode: updates value, no auto input-filled on selection
 *  - Form color integration for selected state
 */
import { otherOptionProps, useOtherOption } from '~/lib/forms/composables/useOtherOption.js'

const props = defineProps({
  ...inputProps,
  options: { type: Array, required: true },
  multiple: { type: Boolean, default: false },
  optionKey: { type: String, default: 'value' },
  emitKey: { type: String, default: 'value' },
  displayKey: { type: String, default: 'name' },
  clearable: { type: Boolean, default: false },
  allowCreation: { type: Boolean, default: false },
  minSelection: { type: Number, default: null },
  maxSelection: { type: Number, default: null },
  presentation: { type: String, default: 'classic' },
  optionDisplayMode: { type: String, default: 'text_only' },
  optionImageSize: { type: String, default: 'md' },
  ...otherOptionProps
})

const emit = defineEmits(['update:modelValue', 'focus', 'blur', 'input-filled'])

// Use form input composable with variants config
const {
  compVal,
  inputWrapperProps,
  resolvedTheme,
  resolvedSize,
  resolvedBorderRadius,
  ariaInvalid,
  ariaDescribedBy,
  inputId,
  ui
} = useFormInput(props, { emit, slots: useSlots() }, {
  variants: focusedSelectorInputTheme
})

const {
  resolvedOptions,
  selectionValue,
  isOtherSelected,
  otherText,
  otherTextDir,
  setOtherText,
  answeredCount,
  claimedCount,
  contributesToAnswer,
  otherOptionValue
} = useOtherOption(props, compVal)

const otherInput = ref(null)

// The advance is fired from a timer, and picking "other" has to be able to call
// it off. Without a handle there is nothing to cancel, so a choice made moments
// earlier carries the respondent past the box they just opened — very reachable
// with the single-letter shortcuts this renderer offers.
const autoAdvanceTimer = ref(null)

onBeforeUnmount(() => {
  if (autoAdvanceTimer.value) clearTimeout(autoAdvanceTimer.value)
})

// Local state
const focusedIdx = ref(-1)
const root = ref(null)
const animatingOption = ref(null) // Track which option is animating

// Computed properties
const optionStyle = computed(() => ({
  '--bg-form-color': props.color,
  '--text-form-color': props.color
}))

const hasImages = computed(() => ['text_and_image', 'image_only'].includes(props.optionDisplayMode))

const imageSizeClass = computed(() => {
  const sizes = {
    sm: 'w-12 h-12',
    md: 'w-20 h-20',
    lg: 'w-28 h-28'
  }
  return sizes[props.optionImageSize] || sizes.md
})

// Use variants from composable (already handles UI merging properly)
const variantSlots = computed(() => ui.value)

// Helper functions that accept dynamic variants (selected, disabled, animating)
// Note: These need to recreate variants since ui from composable is already computed
// with base variants. For dynamic per-option variants, we need to call tv() again
const focusedSelectorVariants = computed(() => tv(focusedSelectorInputTheme, props.ui))

const optionClasses = (option) => {
  const selected = isSelected(option)
  const isAnimating = animatingOption.value === getOptionValue(option)
  return focusedSelectorVariants.value({
    theme: resolvedTheme.value,
    size: resolvedSize.value,
    borderRadius: resolvedBorderRadius.value,
    selected,
    animating: isAnimating,
    disabled: props.disabled
  }).option({ class: props.ui?.slots?.option })
}

const buttonClasses = (selected, isDisabled) => focusedSelectorVariants.value({
  theme: resolvedTheme.value,
  size: resolvedSize.value,
  selected,
  disabled: isDisabled
}).optionButton({ class: props.ui?.slots?.optionButton })

const labelClasses = (selected) => focusedSelectorVariants.value({
  theme: resolvedTheme.value,
  size: resolvedSize.value,
  borderRadius: resolvedBorderRadius.value,
  selected
}).label({ class: props.ui?.slots?.label })

const textClasses = () => variantSlots.value.optionText({ class: props.ui?.slots?.optionText })

const checkmarkClasses = (option) => {
  const selected = isSelected(option)
  const isAnimating = animatingOption.value === getOptionValue(option)
  return focusedSelectorVariants.value({
    theme: resolvedTheme.value,
    size: resolvedSize.value,
    selected,
    animating: isAnimating
  }).checkmark({ class: props.ui?.slots?.checkmark })
}

// Methods
function getOptionLabel(idx) {
  const option = resolvedOptions.value[idx]
  // Use custom letter if provided, otherwise default to A, B, C, etc.
  if (option?.letter && typeof option.letter === 'string' && option.letter.length > 0) {
    return option.letter.toUpperCase().charAt(0)
  }
  // Convert index to A, B, C, etc.
  return String.fromCharCode(65 + idx)
}

function getOptionName(option) {
  if (!option) return ''
  if (option[props.displayKey] !== undefined) {
    return option[props.displayKey]
  }
  return option[props.optionKey]?.toString() || ''
}

function getOptionValue(option) {
  if (props.emitKey && option[props.emitKey] !== undefined) {
    return option[props.emitKey]
  }
  return option[props.optionKey]
}

function isSelected(option) {
  const optValue = getOptionValue(option)
  if (props.multiple) {
    return Array.isArray(selectionValue.value) && selectionValue.value.some(val => {
      // Handle both primitive values and objects
      if (typeof val === 'object' && val !== null && typeof optValue === 'object' && optValue !== null) {
        return val[props.optionKey] === optValue[props.optionKey]
      }
      return val === optValue
    })
  }
  if (typeof selectionValue.value === 'object' && selectionValue.value !== null && typeof optValue === 'object' && optValue !== null) {
    return selectionValue.value[props.optionKey] === optValue[props.optionKey]
  }
  return selectionValue.value === optValue
}

function selectOption(option, fromKeyboard = false) {
  if (props.disabled || option.disabled) return
  
  const optValue = getOptionValue(option)
  
  if (props.multiple) {
    // Multiple selection mode: just update value, no input-filled emission
    let newValue = Array.isArray(selectionValue.value) ? [...selectionValue.value] : []
    
    // Check if already selected
    const selectedIdx = newValue.findIndex(val => {
      if (typeof val === 'object' && val !== null && typeof optValue === 'object' && optValue !== null) {
        return val[props.optionKey] === optValue[props.optionKey]
      }
      return val === optValue
    })
    
    if (selectedIdx > -1) {
      // Check min selection constraint. Counted in answers rather than lit
      // rows, because an "other" row with an empty box is lit and answers
      // nothing — and min/max are enforced on what gets submitted.
      if (props.minSelection && answeredCount.value <= props.minSelection && contributesToAnswer(optValue)) {
        return // Don't allow deselection if it would go below min
      }
      newValue.splice(selectedIdx, 1)
    } else {
      // Check max selection constraint. Slots spoken for, not answers given: a
      // lit "other" row holds the slot its box is about to fill.
      if (props.maxSelection && claimedCount.value >= props.maxSelection) {
        return // Don't allow selection if at max
      }
      newValue.push(optValue)
    }
    selectionValue.value = newValue
  } else {
    // For single selection, animate then emit input-filled
    const newValue = isSelected(option) && props.clearable ? null : optValue
    
    if (newValue != null) {
      // Update value immediately
      selectionValue.value = newValue

      // Picking "other" is only half an answer, and this renderer slides to the
      // next question on its own. Advancing here would carry the respondent
      // past the box before they could type in it.
      if (newValue === otherOptionValue.value) {
        if (autoAdvanceTimer.value) {
          clearTimeout(autoAdvanceTimer.value)
          autoAdvanceTimer.value = null
        }
        animatingOption.value = null
        nextTick(() => otherInput.value?.focus())
        return
      }

      // Show animation
      animatingOption.value = optValue

      // Wait for animation then emit
      if (autoAdvanceTimer.value) clearTimeout(autoAdvanceTimer.value)
      autoAdvanceTimer.value = setTimeout(() => {
        autoAdvanceTimer.value = null
        animatingOption.value = null
        emit('input-filled')
      }, fromKeyboard ? 400 : 300) // Slightly longer for keyboard for better visual feedback
    } else if (props.clearable) {
      selectionValue.value = null
    }
  }
}

function onKeydown(e) {
  if (props.disabled || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
  const len = resolvedOptions.value.length
  if (len === 0) return
  const focusedButton = e.target.closest?.('button[role="option"]')
  if (focusedButton && root.value?.contains(focusedButton)) {
    focusedIdx.value = [...root.value.querySelectorAll('button[role="option"]')].indexOf(focusedButton)
  }
  
  // Handle letter shortcuts (A, B, C, etc. or custom letters)
  if (e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
    e.preventDefault()
    e.stopPropagation()
    const upperKey = e.key.toUpperCase()
    
    // First, check for custom letters
    let matchedIdx = -1
    for (let i = 0; i < len; i++) {
      const option = resolvedOptions.value[i]
      if (option?.letter && typeof option.letter === 'string') {
        if (option.letter.toUpperCase().charAt(0) === upperKey) {
          matchedIdx = i
          break
        }
      }
    }
    
    // If no custom letter matched, try default A-Z mapping
    if (matchedIdx === -1) {
      const charCode = upperKey.charCodeAt(0)
      const defaultIdx = charCode - 65 // A=0, B=1, C=2, etc.
      
      // Check if this index exists and doesn't have a custom letter
      if (defaultIdx >= 0 && defaultIdx < len && !resolvedOptions.value[defaultIdx]?.letter) {
        matchedIdx = defaultIdx
      }
    }
    
    // Select the matched option
    if (matchedIdx >= 0 && matchedIdx < len && !resolvedOptions.value[matchedIdx]?.disabled) {
      selectOption(resolvedOptions.value[matchedIdx], true) // Pass true for keyboard selection
      // Don't set focusedIdx for letter selection - keep it at -1
      // This way, pressing Enter after letter selection will emit input-filled
      // Don't focus button for letter selection - keep focus on container
    }
    return
  }
  
  const nextIndex = getChoiceNavigationIndex(e.key, focusedIdx.value, {
    count: len,
    direction: getComputedStyle(e.currentTarget).direction,
    isDisabled: index => resolvedOptions.value[index]?.disabled,
  })
  if (nextIndex !== null) {
    e.preventDefault()
    e.stopPropagation()
    if (nextIndex >= 0) {
      focusedIdx.value = nextIndex
      focusButton(nextIndex)
    }
  } else if (["Enter", " ", "Spacebar"].includes(e.key)) {
    e.preventDefault()
    e.stopPropagation()
    if (focusedIdx.value >= 0 && focusedIdx.value < len) {
      // Option is focused via arrow keys - select it
      selectOption(resolvedOptions.value[focusedIdx.value], true)
    } else {
      // No option focused - user wants to skip or confirm multiple selection
      // Emit input-filled to move to next field
      emit('input-filled')
    }
  }
}

function focusButton(idx) {
  nextTick(() => {
    const btns = root.value?.querySelectorAll('button[role="option"]')
    if (btns && btns[idx]) btns[idx].focus()
  })
}

// Computed for validation display
const selectedCount = computed(() => {
  if (!props.multiple) return 0
  // The answer, not the lit rows: an "other" row with an empty box is lit and
  // answers nothing, and min/max are enforced on what is submitted.
  return answeredCount.value
})

// Watchers
watch(compVal, () => {
  // Reset focusedIdx when value changes to allow Enter key to emit input-filled
  // instead of selecting the previously focused option
  focusedIdx.value = -1
})
</script>

<style scoped>
@keyframes flash-blink-light {
  0%, 100% {
    background-color: color-mix(in srgb, var(--bg-form-color) 20%, transparent);
  }
  20% {
    background-color: color-mix(in srgb, var(--bg-form-color) 45%, transparent);
  }
  40% {
    background-color: color-mix(in srgb, var(--bg-form-color) 20%, transparent);
  }
  60% {
    background-color: color-mix(in srgb, var(--bg-form-color) 45%, transparent);
  }
  80% {
    background-color: color-mix(in srgb, var(--bg-form-color) 20%, transparent);
  }
}

@keyframes flash-blink-dark {
  0%, 100% {
    background-color: color-mix(in srgb, var(--bg-form-color) 25%, transparent);
  }
  20% {
    background-color: color-mix(in srgb, var(--bg-form-color) 50%, transparent);
  }
  40% {
    background-color: color-mix(in srgb, var(--bg-form-color) 25%, transparent);
  }
  60% {
    background-color: color-mix(in srgb, var(--bg-form-color) 50%, transparent);
  }
  80% {
    background-color: color-mix(in srgb, var(--bg-form-color) 25%, transparent);
  }
}

.flash-animation {
  animation: flash-blink-light 0.5s ease-in-out;
}

/* Plain descendant selector, NOT `:global(.dark) .flash-animation`: Vue's
 * scoped-style compiler replaces the whole selector with the contents of
 * `:global()`, which published `.dark { animation: flash-blink-dark }` and ran
 * the flash on `<html class="dark">` itself. An ancestor compound needs no
 * scope attribute — only the last one gets it. */
.dark .flash-animation {
  animation: flash-blink-dark 0.5s ease-in-out;
}
</style>

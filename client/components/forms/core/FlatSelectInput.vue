<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <Loader
      v-if="loading"
      key="loader"
      class="h-6 w-6 text-brand-600 mx-auto"
    />
    <div
      v-else
      :id="id || name"
      :class="[
        ui.container({ class: props.ui?.slots?.container }),
        hasImages && optionDisplayMode === 'image_only' ? '!grid grid-cols-2 gap-2 sm:grid-cols-3' : ''
      ]"
      :role="multiple ? 'group' : 'radiogroup'"
      :aria-required="multiple ? undefined : ariaRequired"
      :aria-label="groupAriaLabel"
      :aria-invalid="hasError ? 'true' : null"
      :aria-describedby="ariaDescribedBy"
    >
      <template
        v-if="resolvedOptions && resolvedOptions.length"
      >
        <template
          v-for="(option, index) in resolvedOptions"
          :key="option[optionKey]"
        >
        <div
          :role="multiple?'checkbox':'radio'"
          :aria-checked="isSelected(option[optionKey])"
          :class="[
            ui.option({ optionDisabled: disabled || disableOptions.includes(option[optionKey]) || isOptionDisabled(option[optionKey]), class: props.ui?.slots?.option }),
            hasImages && optionDisplayMode === 'image_only' ? 'relative flex-col items-center justify-center !p-1' : ''
          ]"
          :tabindex="getOptionTabIndex(index)"
          @click="onSelect(option[optionKey])"
          @keydown="handleKeydown($event, index)"
        >
          <template v-if="!hasImages || optionDisplayMode !== 'image_only'">
            <template v-if="multiple">
              <CheckboxIcon
                :is-checked="isSelected(option[optionKey])"
                :color="color"
                :theme="resolvedTheme"
              />
            </template>
            <template v-else>
              <RadioButtonIcon
                :is-checked="isSelected(option[optionKey])"
                :color="color"
                :theme="resolvedTheme"
              />
            </template>
          </template>
          <UTooltip
            :text="optionDisplayMode === 'image_only' ? option[displayKey] : resolvedDisableOptionsTooltip"
            :disabled="optionDisplayMode !== 'image_only' && !disableOptions.includes(option[optionKey])"
            class="w-full"
          >
            <slot
              name="option"
              :option="option"
              :selected="isSelected(option[optionKey])"
            >
              <div class="flex items-center" :class="optionDisplayMode === 'image_only' ? 'justify-center' : ''">
                <div v-if="hasImages && !option.isOtherOption" class="relative shrink-0" :class="optionDisplayMode === 'image_only' ? '' : 'me-3'">
                  <img
                    v-if="option.image"
                    :src="option.image"
                    :alt="option[displayKey]"
                    :class="imageSizeClass"
                    class="rounded object-cover"
                  >
                  <div
                    v-else
                    :class="imageSizeClass"
                    class="flex items-center justify-center rounded bg-neutral-200 dark:bg-neutral-700"
                    aria-hidden="true"
                  >
                    <Icon name="heroicons:photo" class="size-4 text-neutral-400" />
                  </div>
                  <div
                    v-if="optionDisplayMode === 'image_only' && isSelected(option[optionKey])"
                    class="absolute end-1 top-1 flex size-5 items-center justify-center rounded-full"
                    :style="{ backgroundColor: color }"
                  >
                    <Icon name="heroicons:check" class="size-3 text-white" />
                  </div>
                </div>
                <p v-if="optionDisplayMode !== 'image_only'" class="flex-grow">
                  {{ option[displayKey] }}
                </p>
              </div>
            </slot>
          </UTooltip>
        </div>
        <!--
          Rendered as a sibling rather than inside the option row: the row owns
          a click handler and a keydown handler, and nesting a text box in it
          would make every keystroke navigate the list.
        -->
        <div
          v-if="option.isOtherOption && isSelected(option[optionKey])"
          :class="ui.option({ class: props.ui?.slots?.option })"
        >
          <input
            ref="otherInput"
            :value="otherText"
            type="text"
            :dir="otherTextDir"
            :name="`${name}_other_text`"
            :disabled="disabled"
            :placeholder="otherPlaceholder || $t('forms.select.other_placeholder')"
            :aria-label="otherLabel"
            :style="inputStyle"
            class="w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm text-neutral-700 focus:ring-2 focus:outline-hidden dark:border-neutral-600 dark:bg-notion-dark-light dark:text-neutral-300"
            @input="setOtherText($event.target.value)"
          >
        </div>
        </template>
      </template>
      <div
        v-else
        :class="[ui.option({ class: props.ui?.slots?.option }), '!text-neutral-500 !cursor-not-allowed']"
      >
        {{ $t('forms.select.noOptionAvailable') }}
      </div>
    </div>

    <template #help>
      <slot name="help" />
    </template>

    <template
      v-if="multiple && (minSelection || maxSelection) && selectedCount > 0"
      #bottom_after_help
    >
      <small :class="ui.help({ class: props.ui?.slots?.help })">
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

<script>
import {inputProps, useFormInput} from "../useFormInput.js"
import RadioButtonIcon from "./components/RadioButtonIcon.vue"
import CheckboxIcon from "./components/CheckboxIcon.vue"
import { flatSelectInputTheme } from "~/lib/forms/themes/flat-select-input.theme.js"
import { AUTO_ADVANCE_FEEDBACK_MS } from "~/lib/forms/focused-auto-next.js"
import { otherOptionProps, useOtherOption } from "~/lib/forms/composables/useOtherOption.js"

/**
 * Options: {name,value} objects
 */
export default {
  name: "FlatSelectInput",
  components: {RadioButtonIcon, CheckboxIcon},

  props: {
    ...inputProps,
    options: {type: Array, required: true},
    optionKey: {type: String, default: "value"},
    emitKey: {type: String, default: "value"},
    displayKey: {type: String, default: "name"},
    loading: {type: Boolean, default: false},
    multiple: { type: Boolean, default: false },
    disableOptions: { type: Array, default: () => [] },
    disableOptionsTooltip: { type: String, default: null },
    clearable: { type: Boolean, default: false },
    minSelection: { type: Number, default: null },
    maxSelection: { type: Number, default: null },
    optionDisplayMode: { type: String, default: 'text_only' },
    optionImageSize: { type: String, default: 'md' },
    ...otherOptionProps
  },
  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: flatSelectInputTheme,
      additionalVariants: {
        loading: props.loading,
        multiple: props.multiple
      }
    })
    return {
      ...formInput,
      ...useOtherOption(props, formInput.compVal),
      props
    }
  },
  data() {
    return {
      autoAdvanceTimer: null,
    }
  },
  computed: {
    groupAriaLabel() {
      const fallback = this.$t(this.multiple
        ? 'forms.flat_select.select_options_aria'
        : 'forms.flat_select.select_option_aria')
      const base = this.label || fallback
      // A checkbox group is a `group`, which cannot carry `aria-required`, and
      // no single checkbox in it is required on its own -- so without this the
      // respondent is never told an answer is expected at all.
      if (!this.multiple || this.ariaRequired !== 'true') return base
      return `${base}, ${this.requiredWord}`
    },
    selectedOptions() {
      if (!this.selectionValue) return []
      
      if (this.multiple) {
        return this.resolvedOptions.filter(option => this.selectionValue.includes(option[this.optionKey]))
      }
      
      return this.resolvedOptions.find(option => option[this.optionKey] === this.selectionValue) || null
    },
    selectedCount() {
      if (!this.multiple) return 0
      // The answer, not the lit rows: an "other" row with an empty box is lit
      // and answers nothing, and min/max are enforced on what is submitted.
      return this.answeredCount
    },
    maxSelectionReached() {
      if (!this.multiple || !this.maxSelection) return false
      // Slots spoken for, not answers given: a lit "other" row holds the slot
      // its box is about to fill, so the last one cannot be spent elsewhere
      // while the respondent is still typing into it.
      return this.claimedCount >= this.maxSelection
    },
    resolvedDisableOptionsTooltip() {
      return this.disableOptionsTooltip || this.$t('forms.flat_select.disabled_option_tooltip')
    },
    hasImages() {
      return ['text_and_image', 'image_only'].includes(this.optionDisplayMode)
    },
    imageSizeClass() {
      return { sm: 'size-12', md: 'size-20', lg: 'size-28' }[this.optionImageSize] || 'size-20'
    },
  },
  beforeUnmount() {
    if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
  },

  methods: {
    /**
     * Let the respondent see their answer register before the focused renderer
     * slides to the next question; advancing on the same tick makes a mis-click
     * impossible to notice, let alone undo.
     */
    scheduleAutoAdvance() {
      if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
      this.autoAdvanceTimer = setTimeout(() => {
        this.autoAdvanceTimer = null
        this.$emit('input-filled')
      }, AUTO_ADVANCE_FEEDBACK_MS)
    },
    onSelect(value) {
      if (this.disabled || this.disableOptions.includes(value) || this.isOptionDisabled(value)) {
        return
      }

      if (this.multiple) {
        const emitValue = Array.isArray(this.selectionValue) ? [...this.selectionValue] : []

        // Already in value, remove it only if clearable or not the last item
        if (this.isSelected(value)) {
          // A lit row that answers nothing — "other" with an empty box — is not
          // protected by min/required: taking it away cannot drop the answer
          // count, and guarding it left the row lit with no way to put it out.
          if (!this.contributesToAnswer(value)) {
            this.selectionValue = emitValue.filter((item) => item !== value)
            return
          }

          const nextLen = this.answeredCount - 1
          if (this.minSelection && nextLen < this.minSelection) return
          if (this.clearable || nextLen >= 1) {
            this.selectionValue = emitValue.filter((item) => item !== value)
          }
          return
        }

        // Otherwise add value
        emitValue.push(value)
        this.selectionValue = emitValue
      } else {
        // For single select, only change value if it's different or clearable
        if (this.selectionValue !== value || this.clearable) {
          const nextVal = this.selectionValue === value && this.clearable ? null : value
          this.selectionValue = nextVal
          if (nextVal !== null && nextVal !== undefined && nextVal !== this.otherOptionValue) {
            this.scheduleAutoAdvance()
          }
        }
      }

      // Picking "other" is only half an answer. In a focused form the renderer
      // would otherwise slide to the next question before the respondent had
      // anywhere to type, so the box is given focus instead.
      if (value === this.otherOptionValue && this.isSelected(value)) {
        // A previous choice may already have armed the advance; it only ever
        // cancels itself when another one is scheduled, and none is here.
        if (this.autoAdvanceTimer) {
          clearTimeout(this.autoAdvanceTimer)
          this.autoAdvanceTimer = null
        }

        this.$nextTick(() => {
          const box = Array.isArray(this.$refs.otherInput) ? this.$refs.otherInput[0] : this.$refs.otherInput
          box?.focus()
        })
      }
    },
    isSelected(value) {
      if (!this.selectionValue) return false

      if (this.multiple) {
        return this.selectionValue.includes(value)
      }
      return this.selectionValue === value
    },
    isOptionDisabled(value) {
      if (!this.multiple || !this.maxSelection) return false
      // Allow deselection of already selected options
      const isSelected = this.isSelected(value)
      return !isSelected && this.maxSelectionReached
    },
    getOptionName(option) {
      return option ? option[this.displayKey] : ''
    },
    getSelectedOptionsNames() {
      if (!this.selectionValue) return []
      
      if (this.multiple) {
        return this.selectedOptions.map(option => option[this.displayKey])
      }
      
      return [this.getOptionName(this.selectedOptions)]
    },
    handleKeydown(event, currentIndex) {
      if (this.disabled || !this.resolvedOptions || this.resolvedOptions.length === 0) return

      const maxIndex = this.resolvedOptions.length - 1
      let nextIndex = currentIndex

      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault()
          nextIndex = Math.min(currentIndex + 1, maxIndex)
          break
        case 'ArrowUp':
          event.preventDefault()
          nextIndex = Math.max(currentIndex - 1, 0)
          break
        case 'Enter':
        case ' ':
          event.preventDefault()
          if (this.resolvedOptions[currentIndex]) {
            this.onSelect(this.resolvedOptions[currentIndex][this.optionKey])
          }
          return
        case 'Home':
          event.preventDefault()
          nextIndex = 0
          break
        case 'End':
          event.preventDefault()
          nextIndex = maxIndex
          break
        default:
          // For single select, allow typing to jump to options
          if (!this.multiple && event.key.length === 1) {
            const char = event.key.toLowerCase()
            const startIndex = (currentIndex + 1) % this.resolvedOptions.length
            
            for (let i = 0; i < this.resolvedOptions.length; i++) {
              const searchIndex = (startIndex + i) % this.resolvedOptions.length
              const option = this.resolvedOptions[searchIndex]
              const optionText = option[this.displayKey].toLowerCase()
              
              if (optionText.startsWith(char)) {
                event.preventDefault()
                nextIndex = searchIndex
                break
              }
            }
          } else {
            return
          }
          break
      }

      // Move focus to the next option
      if (nextIndex !== currentIndex) {
        this.focusOnOption(nextIndex)
      }
    },
    focusOnOption(index) {
      // Find the option element and focus it
      this.$nextTick(() => {
        const optionElements = this.$el.querySelectorAll('[role="checkbox"], [role="radio"]')
        const optionElement = optionElements[index]
        if (optionElement) {
          optionElement.focus()
        }
      })
    },
    getOptionTabIndex(index) {
      // Make the first selected option focusable, or first option if none selected
      if (this.selectionValue) {
        if (this.multiple && Array.isArray(this.selectionValue) && this.selectionValue.length > 0) {
          const firstSelectedIndex = this.resolvedOptions.findIndex(option => 
            this.selectionValue.includes(option[this.optionKey])
          )
          return index === (firstSelectedIndex >= 0 ? firstSelectedIndex : 0) ? '0' : '-1'
        } else if (!this.multiple) {
          const selectedIndex = this.resolvedOptions.findIndex(option => 
            option[this.optionKey] === this.selectionValue
          )
          return index === (selectedIndex >= 0 ? selectedIndex : 0) ? '0' : '-1'
        }
      }
      return index === 0 ? '0' : '-1'
    },
  },
}
</script>

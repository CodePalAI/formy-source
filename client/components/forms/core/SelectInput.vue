<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <v-select
      v-model="selectionValue"
      :dusk="name"
      :data="finalOptions"
      :label="label"
      :option-key="optionKey"
      :emit-key="emitKey"
      :required="required"
      :multiple="multiple"
      :clearable="clearable"
      :searchable="searchable"
      :search-keys="searchKeys"
      :loading="loading"
      :color="color"
      :placeholder="placeholder"
      :uppercase-labels="uppercaseLabels"
      :has-error="hasError"
      :described-by="ariaDescribedBy"
      :input-id="inputId"
      :label-id="label ? labelId : null"
      :aria-required="ariaRequired"
      :allow-creation="allowCreation"
      :disabled="disabled"
      :remote="remote"
      :dropdown-class="dropdownClass"
      :min-selection="minSelection"
      :max-selection="maxSelection"
      :selection-count="claimedCount"
      :theme="resolvedTheme"
      :size="resolvedSize"
      :border-radius="resolvedBorderRadius"
      :ui="ui"
      @update-options="updateOptions"
      @update:model-value="updateModelValue"
    >
      <template #selected="{ option }">
        <template v-if="multiple">
          <div class="flex items-center truncate me-6">
            <template v-if="hasImages && selectedOptionsWithImages.length > 0">
              <div class="flex items-center gap-1">
                <img
                  v-for="optionImage in selectedOptionsWithImages.slice(0, 3)"
                  :key="optionImage.value"
                  :src="optionImage.image"
                  :alt="optionImage.name"
                  :title="optionImage.name"
                  class="size-5 shrink-0 rounded object-cover"
                >
                <span v-if="selectedValues.length > 3" class="text-sm text-neutral-500">
                  +{{ selectedValues.length - 3 }}
                </span>
              </div>
            </template>
            <span
              v-else
              class="truncate"
              :class="ui.selected({ class: props.ui?.slots?.selected })"
            >
              {{ getOptionNames(selectedValues).join(', ') }}
            </span>
          </div>
        </template>
        <template v-else>
          <slot
            name="selected"
            :option="option"
            :option-name="getOptionName(option)"
          >
            <div class="flex items-center gap-2 truncate me-6">
              <img
                v-if="hasImages && getOptionImage(option)"
                :src="getOptionImage(option)"
                :alt="getOptionName(option)"
                :title="optionDisplayMode === 'image_only' ? getOptionName(option) : ''"
                class="size-5 shrink-0 rounded object-cover"
              >
              <div
                v-if="optionDisplayMode !== 'image_only'"
                :class="ui.selected({ class: props.ui?.slots?.selected })"
              >
                {{ getOptionName(option) }}
              </div>
            </div>
          </slot>
        </template>
      </template>
      <template #option="{ option, selected }">
        <slot
          name="option"
          :option="option"
          :selected="selected"
        >
          <span class="flex items-center">
            <img
              v-if="hasImages && option.image"
              :src="option.image"
              :alt="option.name"
              :title="optionDisplayMode === 'image_only' ? option.name : ''"
              :class="imageSizeClass"
              class="me-3 shrink-0 rounded object-cover"
            >
            <div
              v-else-if="hasImages && !option.isOtherOption"
              :class="imageSizeClass"
              class="me-3 flex shrink-0 items-center justify-center rounded bg-neutral-200 dark:bg-neutral-700"
              aria-hidden="true"
            >
              <Icon name="heroicons:photo" class="size-4 text-neutral-400" />
            </div>
            <p
              v-if="optionDisplayMode !== 'image_only'"
              class="flex-grow"
              :class="ui.option({ class: props.ui?.slots?.option })"
            >
              {{ getOptionName(option) }}
            </p>
            <span
              v-if="selected"
              class="absolute inset-y-0 end-0 pe-4 flex items-center dark:text-white"
            >
              <Icon
                name="heroicons:check-16-solid"
                class="w-5 h-5"
              />
            </span>
          </span>
        </slot>
      </template>
    </v-select>

    <!--
      Below the list rather than inside it: a dropdown closes on choice, and the
      box has to stay reachable once it has.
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
      :style="inputStyle"
      class="mt-2 w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-neutral-700 focus:ring-2 focus:outline-hidden dark:border-neutral-600 dark:bg-notion-dark-light dark:text-neutral-300"
      @input="setOtherText($event.target.value)"
    >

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
import { computed } from 'vue'
import { inputProps, useFormInput } from '../useFormInput.js'
import { selectInputTheme } from '~/lib/forms/themes/select-input.theme.js'
import { otherOptionProps, useOtherOption } from '~/lib/forms/composables/useOtherOption.js'

/**
 * Options: {name,value} objects
 */
export default {
  name: 'SelectInput',
  components: {},

  props: {
    ...inputProps,
    options: { type: Array, required: true },
    optionKey: { type: String, default: 'value' },
    emitKey: { type: String, default: 'value' },
    displayKey: { type: String, default: 'name' },
    loading: { type: Boolean, default: false },
    multiple: { type: Boolean, default: false },
    searchable: { type: Boolean, default: false },
    // Option fields the search box matches, as in VSelect. The country picker
    // adds English names and codes to the Hebrew name it shows.
    searchKeys: { type: Array, default: () => ['name'] },
    clearable: { type: Boolean, default: false },
    allowCreation: { type: Boolean, default: false },
    dropdownClass: { type: String, default: 'w-full' },
    remote: { type: Function, default: null },
    minSelection: { type: Number, default: null },
    maxSelection: { type: Number, default: null },
    optionDisplayMode: { type: String, default: 'text_only' },
    optionImageSize: { type: String, default: 'md' },
    ...otherOptionProps
  },
  setup(props, context) {
    const additionalVariants = computed(() => ({
      loading: props.loading,
      multiple: props.multiple,
      searchable: props.searchable,
      clearable: props.clearable
    }))

    const formInput = useFormInput(props, context, {
      variants: selectInputTheme,
      additionalVariants
    })

    return {
      ...formInput,
      ...useOtherOption(props, formInput.compVal),
      props
    }
  },
  data() {
    return {
      additionalOptions: [],
      selectedValues: []
    }
  },
  computed: {
    finalOptions() {
      const listed = this.options.concat(this.additionalOptions)

      if (!this.allowOther) return listed

      // The "other" row keeps the end of the list even when a respondent has
      // created options of their own during this session.
      return listed.concat(this.resolvedOptions.slice(this.options.length))
    },
    selectedCount() {
      if (!this.multiple) return 0
      // The answer, not the lit rows: an "other" row with an empty box is lit
      // and answers nothing, and min/max are enforced on what is submitted.
      return this.answeredCount
    },
    hasImages() {
      return ['text_and_image', 'image_only'].includes(this.optionDisplayMode)
    },
    imageSizeClass() {
      return { sm: 'size-12', md: 'size-20', lg: 'size-28' }[this.optionImageSize] || 'size-20'
    },
    selectedOptionsWithImages() {
      if (!Array.isArray(this.selectedValues)) return []
      return this.selectedValues
        .map(value => this.finalOptions.find(option => option?.[this.optionKey] === value))
        .filter(option => option?.image)
    },
  },
  watch: {
    // Mirror every external value change, not just the first one: prefills
    // edited in the form editor's live preview (and logic/URL-driven values)
    // can set *and clear* the value after mount.
    selectionValue: {
      handler() {
        this.handleCompValChanged()
      },
      immediate: false
    }
  },
  mounted() {
    this.handleCompValChanged()
  },
  methods: {
    getOptionName(val) {
      if (val == null) return ''
      const option = this.finalOptions.find((optionCandidate) => {
        return optionCandidate && optionCandidate[this.optionKey] === val ||
          (typeof val === 'object' && val && optionCandidate && optionCandidate[this.optionKey] === val[this.optionKey])
      })
      if (option && option[this.displayKey] !== undefined) {
        return option[this.displayKey]
      }
      return val.toString() // Convert to string to ensure it's not null
    },
    getOptionNames(values) {
      if (!Array.isArray(values)) return []
      return values.map(val => this.getOptionName(val)).filter(Boolean)
    },
    getOptionImage(val) {
      if (val == null) return null
      const option = this.finalOptions.find(optionCandidate => {
        return optionCandidate && optionCandidate[this.optionKey] === val ||
          (typeof val === 'object' && val && optionCandidate && optionCandidate[this.optionKey] === val[this.optionKey])
      })
      return option?.image || null
    },
    updateModelValue(newValues) {
      this.selectedValues = newValues ?? []
      if (!this.multiple) {
        // "Other" with an empty box is not an answer yet, so the focused
        // renderer must not slide on to the next question; the box below is
        // given focus instead.
        if (newValues === this.otherOptionValue) {
          this.$nextTick(() => this.$refs.otherInput?.focus())
          return
        }
        const hasValue = newValues !== null && newValues !== undefined && newValues !== ''
        if (hasValue) this.$emit('input-filled')
      }
    },
    updateOptions(newItem) {
      if (newItem) {
        this.additionalOptions.push(newItem)
      }
    },
    handleCompValChanged() {
      const next = this.selectionValue ?? []
      if (next === this.selectedValues) return
      this.selectedValues = next
    }
  }
}
</script>

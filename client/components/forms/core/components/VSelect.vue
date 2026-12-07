<template>
  <div
    ref="select"
    :class="variantSlots.container({ class: ui?.slots?.container })"
  >
    <UPopover
      v-model:open="isOpen"
      :content="{
        align: resolvedPopoverAlign,
        side: 'bottom',
        sideOffset: 4,
        onOpenAutoFocus: preventAutoFocusScroll
      }"
      :ui="{
        content: 'bg-white dark:!bg-notion-dark-light shadow-xl z-30 overflow-auto ' + borderRadiusClass
      }"
    >
      <template #anchor>
        <div
          :style="inputStyle"
          :class="[variantSlots.anchor({ class: ui?.slots?.anchor }), inputClass]"
        >
        <!--
          `aria-required` is only valid on widget roles, and this trigger is a
          plain button, so the word joins the name instead. Sighted respondents
          get the asterisk beside the label; without this nobody else does.
        -->
        <span
          v-if="ariaRequired === 'true' && inputId"
          :id="`${inputId}-required`"
          class="sr-only"
        >{{ $t('forms.required_announcement') }}</span>
        <button
          :id="inputId"
          ref="trigger"
          type="button"
          :disabled="disabled"
          aria-haspopup="listbox"
          :aria-expanded="isOpen"
          :aria-controls="isOpen ? listboxId : undefined"
          :aria-labelledby="questionLabelledBy"
          :aria-label="questionLabelledBy ? undefined : fallbackAriaLabel"
          :aria-invalid="hasError ? 'true' : null"
          :aria-describedby="describedBy"
          :class="variantSlots.button({ class: ui?.slots?.button })"
          @click.stop="toggleDropdown"
          @focus="onFocus"
          @blur="onBlur"
          @keydown="handleButtonKeydown"
        >
          <div
            :class="variantSlots.buttonInner({ class: ui?.slots?.buttonInner })"
          >
            <transition
              name="fade"
              mode="out-in"
            >
              <Loader
                v-if="loading"
                key="loader"
                class="h-6 w-6 text-form mx-auto"
              />
              <div
                v-else-if="hasSelection"
                key="value"
                class="flex"
              >
                <slot
                  name="selected"
                  :option="modelValue"
                  :toggle="select"
                />
              </div>
              <div
                v-else
                key="placeholder"
              >
                <slot name="placeholder">
                  <div
                    :class="[
                      variantSlots.placeholder({ class: ui?.slots?.placeholder }),
                      { 'py-1': multiple && !loading }
                    ]"
                  >
                    {{ placeholder }}
                  </div>
                </slot>
              </div>
            </transition>
          </div>
          <div
            :class="variantSlots.chevronGradient({ class: ui?.slots?.chevronGradient })"
          />
          <span
            :class="variantSlots.chevronContainer({ class: ui?.slots?.chevronContainer })"
          >
            <Icon
              name="heroicons:chevron-up-down-16-solid" 
              :class="variantSlots.chevronIcon({ class: ui?.slots?.chevronIcon })"
            />
          </span>
        </button>
        <button
          v-if="clearable && showClearButton && !disabled && !isEmpty"
          type="button"
          :aria-label="$t('forms.select.clear_selection')"
          :class="variantSlots.clearButton({ class: ui?.slots?.clearButton })"
          @click.stop.prevent="clear()"
        >
          <Icon
            name="heroicons:x-mark-20-solid"
            :class="variantSlots.clearIcon({ class: ui?.slots?.clearIcon })"
            width="2em"
            dynamic
          />
        </button>
        </div>
      </template>

      <template #content>
        <div
          tabindex="-1"
          role="listbox"
          ref="scrollRef"
          :class="variantSlots.dropdown({ class: ui?.slots?.dropdown })"
          class="w-(--reka-popper-anchor-width)"
          :style="popoverContentStyle"
          :id="listboxId"
          :aria-labelledby="listboxLabelledBy"
          :aria-label="listboxLabel"
          :aria-activedescendant="activeDescendantId"
          @keydown="handleDropdownKeydown"
        >
          <div
            v-if="isSearchable"
            :class="variantSlots.searchContainer({ class: ui?.slots?.searchContainer })"
            :dir="searchDir"
          >
            <input
              ref="searchInput"
              v-model="searchTerm"
              type="text"
              :dir="searchDir"
              :aria-controls="listboxId"
              aria-autocomplete="list"
              :aria-activedescendant="activeDescendantId"
              :class="variantSlots.searchInput({ class: ui?.slots?.searchInput })"
              :placeholder="allowCreation ? $t('forms.select.searchOrTypeToCreateNew') : $t('forms.select.search')"
              @keydown="handleSearchKeydown"
            >
            <div
              v-if="!searchTerm"
              :class="variantSlots.searchIconContainer({ class: ui?.slots?.searchIconContainer })"
            >
              <Icon
                name="heroicons:magnifying-glass-solid"
                :class="variantSlots.searchIcon({ class: ui?.slots?.searchIcon })"
              />
            </div>
            <button
              v-else
              type="button"
              :aria-label="$t('forms.select.clear_search')"
              :class="variantSlots.searchClearContainer({ class: ui?.slots?.searchClearContainer })"
              @click.stop="clearSearch"
              @keydown="handleSearchClearKeydown"
            >
              <Icon
                name="heroicons:backspace"
                :class="variantSlots.searchClearIcon({ class: ui?.slots?.searchClearIcon })"
              />
            </button>
          </div>
          <div
            v-if="loading"
            class="w-full py-2 flex justify-center"
          >
            <Loader class="h-6 w-6 text-brand-600 mx-auto" />
          </div>
          <div
            v-if="filteredOptions.length > 0"
            :class="variantSlots.optionsContainer({ class: ui?.slots?.optionsContainer })"
          >
            <div
              v-if="virtualizer"
              role="presentation"
              :style="{ height: virtualizer.getTotalSize() + 'px', width: '100%', position: 'relative' }"
            >
              <div
                v-for="virtualItem in virtualizer.getVirtualItems()"
                :key="filteredOptions[virtualItem.index] ? filteredOptions[virtualItem.index][optionKey] : virtualItem.index"
                :id="optionId(virtualItem.index)"
                role="option"
                :aria-selected="filteredOptions[virtualItem.index] ? isSelected(filteredOptions[virtualItem.index]) : false"
                :aria-disabled="disabled || Boolean(filteredOptions[virtualItem.index] && disabledOptionsMap[filteredOptions[virtualItem.index][optionKey]])"
                :data-index="virtualItem.index"
                :ref="virtualizer ? virtualizer.measureElement : null"
                :style="[
                  optionStyle,
                  {
                    position: 'absolute',
                    top: virtualItem.start + 'px',
                    left: '0px',
                    width: '100%'
                  }
                ]"
                :class="[
                  variantSlots.option({ class: ui?.slots?.option }),
                  dropdownClass,
                  { 'pe-9': multiple},
                  { 
                    'opacity-50 cursor-not-allowed': filteredOptions[virtualItem.index] && disabledOptionsMap[filteredOptions[virtualItem.index][optionKey]],
                    'cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-900': filteredOptions[virtualItem.index] && !disabledOptionsMap[filteredOptions[virtualItem.index][optionKey]],
                    'bg-gray-100 dark:bg-gray-900': highlightedIndex === virtualItem.index
                  }
                ]"
                @click.stop="filteredOptions[virtualItem.index] && select(filteredOptions[virtualItem.index])"
                @mouseenter="hoverHighlight(virtualItem.index)"
              >
                <slot
                  v-if="filteredOptions[virtualItem.index]"
                  name="option"
                  :option="filteredOptions[virtualItem.index]"
                  :selected="isSelected(filteredOptions[virtualItem.index])"
                />
              </div>
            </div>
            <div v-else>
              <div
                v-for="(option, index) in filteredOptions"
                :key="option[optionKey]"
                :id="optionId(index)"
                role="option"
                :aria-selected="isSelected(option)"
                :aria-disabled="disabled || Boolean(disabledOptionsMap[option[optionKey]])"
                :style="optionStyle"
                :class="[
                  variantSlots.option({ class: ui?.slots?.option }),
                  dropdownClass,
                  { 'pe-9': multiple},
                  { 
                    'opacity-50 cursor-not-allowed': disabledOptionsMap[option[optionKey]],
                    'cursor-pointer hover:bg-gray-100 dark:hover:bg-gray-900': !disabledOptionsMap[option[optionKey]],
                    'bg-gray-100 dark:bg-gray-900': highlightedIndex === index
                  }
                ]"
                @click.stop="select(option)"
                @mouseenter="hoverHighlight(index)"
              >
                <slot
                  name="option"
                  :option="option"
                  :selected="isSelected(option)"
                />
              </div>
            </div>
          </div>
          <slot
            v-else-if="!loading && !showCreateOption"
            name="empty-placeholder"
          >
            <p
              :class="variantSlots.emptyMessage({ class: ui?.slots?.emptyMessage })"
            >
              {{ (allowCreation ? $t('forms.select.typeSomethingToAddAnOption') : $t('forms.select.noOptionAvailable')) }}.
            </p>
          </slot>
          <div
            v-if="showCreateOption"
            class="border-t border-neutral-300 p-1"
          >
            <div
              :id="`${scopeId}-create-option`"
              role="option"
              aria-selected="false"
              :aria-disabled="createOptionDisabled"
              :style="optionStyle"
              :class="[
                variantSlots.createOption({ class: ui?.slots?.createOption }),
                { 'px-3 pe-9': multiple, 'px-3': !multiple },
                { 'opacity-50 cursor-not-allowed': createOptionDisabled },
                { 'bg-gray-100 dark:bg-gray-900': isCreateHighlighted },
                dropdownClass
              ]"
              @click.stop="createOption(searchTerm)"
              @mouseenter="hoverHighlight(createOptionIndex)"
            >
              {{ $t('forms.select.create') }} <span :class="variantSlots.createLabel({ class: ui?.slots?.createLabel })">{{
                createOptionText
              }}</span>
            </div>
          </div>
          <slot name="after-options" />
        </div>
      </template>
    </UPopover>
  </div>
</template>

<script>
import debounce from 'debounce'
import Fuse from 'fuse.js'
import { markRaw, toRaw } from 'vue'
import { tv } from "tailwind-variants"
import { vSelectTheme } from "~/lib/forms/themes/v-select.theme.js"
import { useVirtualizer } from '@tanstack/vue-virtual'
import { useFormDirection } from '~/composables/useFormDirection'
import { fieldDir } from '~/lib/bidi.js'
import { getChoiceNavigationIndex } from '~/lib/forms/choice-navigation.js'
import { documentDirection, resolvePopoverAlign } from '~/lib/forms/popover-align.js'
import {
  buildOptionSearchIndex,
  cleanOptionText,
  findExactOptionIndex,
  isTextMatchTier,
  optionMatchTier,
  prepareOptionQuery,
  rankOptionMatches
} from '~/lib/forms/select-option-search.js'

export default {
  name: 'VSelect',
  components: {},
  directives: {},
  props: {
    data: Array,
    modelValue: { default: null, type: [String, Number, Array, Object, Boolean] },
    inputClass: { type: String, default: null },
    dropdownClass: { type: String, default: 'w-full' },
    loading: { type: Boolean, default: false },
    required: { type: Boolean, default: false },
    multiple: { type: Boolean, default: false },
    searchable: { type: Boolean, default: false },
    clearable: { type: Boolean, default: false },
    hasError: { type: Boolean, default: false },
    /**
     * Ids of the help and error text describing this field. The dropdown
     * trigger is a `<button>`, so a `<label for>` cannot name it and the error
     * rendered by the wrapper is not otherwise connected to it.
     */
    describedBy: { type: String, default: null },
    /**
     * The id of the question's `<label>`, and the id to give this button.
     *
     * A button takes its accessible name from its own contents, which here are
     * the chosen option -- so once a respondent answers, the control announces
     * "חברה, button" and the question it answers is gone. Naming the button
     * with both ids is the ARIA pattern for a select-only combobox: the label
     * first, then the button's own text, giving "סוג הלקוח חברה".
     *
     * Both default to null so every owner-side VSelect keeps the behaviour it
     * has today.
     */
    inputId: { type: String, default: null },
    labelId: { type: String, default: null },
    ariaRequired: { type: String, default: undefined },
    remote: { type: Function, default: null },
    searchKeys: { type: Array, default: () => ['name'] },
    optionKey: { type: String, default: 'id' },
    emitKey: { type: String, default: null },
    color: { type: String, default: '#3B82F6' },
    placeholder: { type: String, default: null },
    /* The field's visible label. SelectInput already passes this; declaring it
     * keeps it off the root element as a stray `label` attribute and lets the
     * trigger borrow it for an accessible name. */
    label: { type: String, default: null },
    uppercaseLabels: { type: Boolean, default: true },
    showClearButton: { type: Boolean, default: true },
    theme: {type: String, default: null},
    size: {type: String, default: null}, 
    borderRadius: {type: String, default: null},
    ui: {type: Object, default: () => ({})},
    allowCreation: { type: Boolean, default: false },
    disabled: { type: Boolean, default: false },
    minSelection: { type: Number, default: null },
    maxSelection: { type: Number, default: null },
    // Supplied when the lit rows and the answers are not the same set — an
    // "other" row holds a slot before its box is filled — so the max-selection
    // guard agrees with what the field lets the respondent do next.
    selectionCount: {
      type: Number,
      default: null
    },
    fuseOptions: { type: Object, default: () => ({}) },
    searchDebounceMs: { type: Number, default: 150 },
    minSearchLength: { type: Number, default: 1 },
    // Explicit popover width control. Accepts number (px) or CSS length string.
    popoverWidth: { type: [String, Number], default: null },
    // `start`, `center` or `end`, or `left` / `right` for the trigger's
    // physical edge (see popover-align.js).
    popoverAlign: { type: String, default: 'start' }
  },
  emits: ['update:modelValue', 'update-options', 'focus', 'blur'],
  setup () {
    const { direction } = useFormDirection()
    return {
      direction
    }
  },
  data () {
    return {
      isOpen: false,
      searchTerm: '',
      debouncedTerm: '',
      defaultValue: this.modelValue ?? null,
      isFocused: false,
      virtualizer: null,
      updateDebouncedTerm: null,
      highlightedIndex: -1,
      // The search the current highlight was chosen for.
      highlightQuery: null,
      // Set while the highlight is the default target picked for a search
      // rather than a row the respondent moved to.
      highlightIsAutomatic: false,
      // The body's direction, read each time the list opens.
      popoverDocumentDir: 'ltr'
    }
  },
  computed: {
    resolvedPopoverAlign () {
      return resolvePopoverAlign(this.popoverAlign, this.popoverDocumentDir)
    },
    /**
     * The search box and its icon and clear button share one direction: the
     * typed text's once there is some, the form's while it is empty. Set on
     * the container too, because the icon and the button are placed by its
     * direction and the input keeps clear of them by its own inline end.
     */
    searchDir () {
      const typed = fieldDir(this.searchTerm)
      if (!typed) return this.direction
      return typed === 'rtl' ? 'rtl' : 'ltr'
    },
    /**
     * Is anything actually chosen?
     *
     * The trigger used to test `modelValue` directly, and for a multi-select
     * that value is an array — so an empty one is truthy and the "has a
     * selection" branch rendered the selected-option slot over nothing at all.
     * The result was a blank box: no placeholder, no chevron affordance, no
     * text. A respondent saw an empty control with no indication of what it
     * asks or that it opens, and a screen reader announced "button" (axe:
     * `button-name`, critical). Single selects were unaffected, because their
     * empty value is `null`.
     */
    hasSelection() {
      if (Array.isArray(this.modelValue)) {
        return this.modelValue.length > 0
      }

      return this.modelValue !== null && this.modelValue !== undefined && this.modelValue !== ''
    },
    /* The trigger's accessible name normally comes from its own content — the
     * selected value, or the placeholder. When a select has neither (no value
     * yet and no placeholder configured) the button reaches a screen reader as
     * an unnamed control, which is a WCAG 4.1.2 failure. Fall back to the field
     * label only in that case, so a button that already announces something
     * keeps announcing it rather than being overridden. */
    scopeId() {
      // `inputId` is optional, and two selects without one would otherwise
      // generate the same ids. `$.uid` is unique per component instance and
      // stable for its lifetime, which is exactly the scope needed here.
      return this.inputId || `vselect-${this.$.uid}`
    },
    listboxId() {
      return `${this.scopeId}-listbox`
    },
    // The open list is named after the question it answers, like its trigger.
    listboxLabelledBy() {
      return this.labelId || undefined
    },
    listboxLabel() {
      return this.labelId ? undefined : (this.label || this.placeholder || undefined)
    },
    questionLabelledBy() {
      if (!this.labelId || !this.inputId) return undefined
      const parts = [this.labelId, this.inputId]
      if (this.ariaRequired === 'true') parts.push(`${this.inputId}-required`)
      return parts.join(' ')
    },
    fallbackAriaLabel() {
      const hasOwnText = this.hasSelection ? true : Boolean(this.placeholder)
      return hasOwnText ? undefined : (this.label || undefined)
    },
    // Resolve theme values with proper reactivity
    resolvedTheme() {
      return this.theme || 'default'
    },
    resolvedSize() {
      return this.size || 'md'
    },
    resolvedBorderRadius() {
      return this.borderRadius || 'small'
    },

    // Create select variants with UI prop merging
    vSelectVariants() {
      return tv(vSelectTheme, this.ui)
    },

    // Single variant computation
    variantSlots() {
      return this.vSelectVariants({
        theme: this.resolvedTheme,
        size: this.resolvedSize,
        borderRadius: this.resolvedBorderRadius,
        hasError: this.hasError,
        disabled: this.disabled,
        focused: this.isFocused,
        isOpen: this.isOpen,
        multiple: this.multiple,
        searchable: this.isSearchable
      })
    },

    // Use variantSlots directly in the template for classes
    borderRadiusClass() {
      return this.variantSlots.anchor().match(/rounded-\S+/)?.[0] || 'rounded-lg'
    },

    optionStyle () {
      return {
        '--bg-form-color': this.color
      }
    },
    inputStyle () {
      return {
        '--tw-ring-color': this.color
      }
    },
    popoverContentStyle () {
      const widthValue = this.popoverWidth !== null && this.popoverWidth !== undefined
        ? (typeof this.popoverWidth === 'number' ? `${this.popoverWidth}px` : String(this.popoverWidth))
        : 'var(--reka-popper-anchor-width)'
      return { width: widthValue }
    },
    debouncedRemote () {
      if (this.remote) {
        return debounce(this.remote, 300)
      }
      return null
    },
    usesLocalSearch () {
      return this.isSearchable && !this.remote
    },
    // The options as plain objects: indexing them through the reactive list
    // would subscribe to every label. Fuse and the comparison index below
    // share this one snapshot, so their positions always agree.
    plainOptions () {
      return Array.isArray(this.data) ? toRaw(this.data).map(item => toRaw(item)) : []
    },
    // Comparison forms of every option, built once per list.
    optionSearch () {
      return markRaw(buildOptionSearchIndex(this.plainOptions, this.searchKeys))
    },
    optionFuse () {
      const items = this.plainOptions
      if (!this.usesLocalSearch || items.length === 0) return null

      const options = Object.assign({
        keys: this.searchKeys,
        threshold: 0.3,
        ignoreLocation: true,
        includeScore: false
      }, this.fuseOptions || {})

      try {
        return markRaw(new Fuse(items, options, Fuse.createIndex(options.keys, items)))
      } catch {
        return markRaw(new Fuse(items, options))
      }
    },
    // The search the visible list answers. A local list is filtered on the
    // debounced term; a remote one is whatever the server last returned.
    listQuery () {
      return this.activeSearchText(this.remote ? this.searchTerm : this.debouncedTerm)
    },
    rankedOptions () {
      const data = Array.isArray(this.data) ? this.data : []
      const term = this.usesLocalSearch ? this.listQuery : ''
      if (!term) return { items: data, tiers: null }

      const fuzzy = this.optionFuse ? this.optionFuse.search(term).map(result => result.refIndex) : []
      const { indices, tiers } = rankOptionMatches(this.optionSearch, term, fuzzy)
      return { items: indices.map(index => data[index]), tiers }
    },
    filteredOptions () {
      return this.rankedOptions.items
    },
    createOptionText () {
      return this.allowCreation ? cleanOptionText(this.searchTerm) : ''
    },
    // Typing an existing option's name picks that option; it is never added
    // a second time, so no "create" row is offered for it.
    showCreateOption () {
      return Boolean(this.createOptionText) &&
        findExactOptionIndex(this.optionSearch, this.createOptionText) < 0
    },
    createOptionDisabled () {
      return this.disabled || this.maxSelectionReached
    },
    // The create row takes the position after the last option.
    createOptionIndex () {
      return this.filteredOptions.length
    },
    isCreateHighlighted () {
      return this.showCreateOption && this.highlightedIndex === this.createOptionIndex
    },
    activeDescendantId () {
      if (this.isCreateHighlighted) return `${this.scopeId}-create-option`
      const index = this.highlightedIndex
      return index >= 0 && index < this.filteredOptions.length ? this.optionId(index) : undefined
    },
    isSearchable () {
      return this.searchable || this.remote !== null || this.allowCreation
    },
    isEmpty () {
      return !this.hasSelection
    },
    selectedCount () {
      if (!this.multiple || !Array.isArray(this.modelValue)) return 0
      // A caller that knows the lit rows and the answers are not the same set
      // passes the real count. Without it the field greys out every remaining
      // option while its own caption still reads "2 of 3".
      if (typeof this.selectionCount === 'number') return this.selectionCount
      return this.modelValue.length
    },
    maxSelectionReached () {
      if (!this.multiple || !this.maxSelection) return false
      return this.selectedCount >= this.maxSelection
    },
    disabledOptionsMap () {
      // Option values can include names inherited by ordinary objects.
      const map = Object.create(null)
      if (!this.multiple || !this.maxSelection || !this.data) return map

      for (const item of this.data) {
        const isSelected = this.isSelected(item)
        map[item[this.optionKey]] = !isSelected && this.maxSelectionReached
      }
      return map
    },
    estimatedItemSizePx () {
      switch (this.resolvedSize) {
        case 'xs': return 28
        case 'sm': return 32
        case 'lg': return 52
        case 'md':
        default: return 40
      }
    }
  },
  watch: {
    disabled (value) {
      if (value) {
        this.isOpen = false
        this.isFocused = false
      }
    },
    searchTerm (val) {
      // Remote search path: the list is about to be replaced, so nothing in it
      // is a target until it is.
      if (this.debouncedRemote) {
        this.highlightedIndex = -1
        this.highlightQuery = null
        this.highlightIsAutomatic = false
        if ((this.remote && val) || (val === '' && !this.modelValue) || (val === '' && this.isOpen)) {
          this.debouncedRemote(val)
        }
      } else if (!cleanOptionText(val)) {
        // An emptied search shows the whole list at once; only typing waits.
        if (this.updateDebouncedTerm?.clear) this.updateDebouncedTerm.clear()
        this.debouncedTerm = val
      } else if (this.updateDebouncedTerm) {
        // Local search path: debounce updates. The highlight stays put until
        // the list it belongs to changes, so it does not flicker per keystroke.
        this.updateDebouncedTerm(val)
      }
    },
    isOpen (val) {
      if (val) {
        this.popoverDocumentDir = documentDirection()
        // A search left in the box from an earlier visit still has a target.
        this.syncHighlight()
        this.$nextTick(() => {
          this.setupVirtualizer()
          // Focus the search input or dropdown for keyboard navigation
          if (this.isSearchable && this.$refs.searchInput) {
            this.$refs.searchInput.focus({ preventScroll: true })
          } else if (this.$refs.scrollRef) {
            this.$refs.scrollRef.focus({ preventScroll: true })
          }
        })
      } else {
        // Reset highlighted index when closing
        this.highlightedIndex = -1
        this.highlightQuery = null
        this.highlightIsAutomatic = false
      }
    },
    filteredOptions (options, previous) {
      this.syncHighlight(options, previous)
      if (this.isOpen) {
        this.$nextTick(() => {
          this.setupVirtualizer()
          if (this.highlightedIndex >= 0) this.scrollToHighlighted()
        })
      }
    },
    resolvedSize () {
      if (this.isOpen) {
        this.$nextTick(() => {
          this.setupVirtualizer()
        })
      }
    },
    popoverWidth () {
      if (this.isOpen) {
        this.$nextTick(() => {
          this.setupVirtualizer()
        })
      }
    }
  },
  mounted () {
    // Initialize the debounce handler for local search
    this.updateDebouncedTerm = debounce((val) => {
      this.debouncedTerm = val
    }, this.searchDebounceMs)
  },
  beforeUnmount () {
    // Clean up virtualizer if it exists
    if (this.virtualizer) {
      this.virtualizer = null
    }
    if (this.updateDebouncedTerm && this.updateDebouncedTerm.clear) {
      this.updateDebouncedTerm.clear()
    }
  },
  methods: {
    optionId(index) {
      return `${this.scopeId}-option-${index}`
    },
    activeSearchText (value) {
      const text = cleanOptionText(value)
      return text.length >= Math.max(1, this.minSearchLength || 0) ? text : ''
    },
    isOptionDisabled (option) {
      return !option || Boolean(this.disabledOptionsMap[option[this.optionKey]])
    },
    optionTier (index) {
      if (this.rankedOptions.tiers) return this.rankedOptions.tiers[index]
      // A remote list keeps the server's order; rank only the option asked about.
      return optionMatchTier(this.optionSearch.entries[index], prepareOptionQuery(this.listQuery))
    },
    /**
     * What Enter picks while a search is active: the best-ranked enabled
     * option. Where respondents may add answers, that option has to contain
     * what was typed; when the list holds only typo-tolerant guesses, the
     * "create" row is the target instead, so new answers can still be added.
     */
    defaultHighlightIndex () {
      if (!this.isOpen || !this.listQuery) return -1

      const first = this.filteredOptions.findIndex(option => !this.isOptionDisabled(option))
      if (!this.allowCreation) return first
      if (first >= 0 && isTextMatchTier(this.optionTier(first))) return first
      return this.showCreateOption && !this.createOptionDisabled ? this.createOptionIndex : -1
    },
    syncHighlight (options = this.filteredOptions, previous = null) {
      const query = this.listQuery
      // The same search over the same options keeps a highlight the
      // respondent moved; anything else gets the default target.
      if (previous && query === this.highlightQuery && this.sameOptions(options, previous)) return

      this.highlightQuery = query
      this.highlightedIndex = this.defaultHighlightIndex()
      this.highlightIsAutomatic = this.highlightedIndex >= 0
    },
    sameOptions (options, previous) {
      if (options === previous) return true
      if (!Array.isArray(options) || !Array.isArray(previous) || options.length !== previous.length) return false
      return options.every((option, index) => option?.[this.optionKey] === previous[index]?.[this.optionKey])
    },
    /**
     * Enter or an arrow key pressed straight after a keystroke acts on the
     * list for everything typed, not on the one still waiting out the
     * debounce: a fast typist's Enter selects the match.
     */
    flushSearch () {
      if (this.remote || this.debouncedTerm === this.searchTerm) return

      const previous = this.filteredOptions
      if (this.updateDebouncedTerm?.clear) this.updateDebouncedTerm.clear()
      this.debouncedTerm = this.searchTerm
      this.syncHighlight(this.filteredOptions, previous)
    },
    moveHighlight (key) {
      const options = this.filteredOptions
      // An automatic highlight is only Enter's target. The first arrow press
      // after typing starts from the top or bottom of the list, as it always
      // has, so "type, ArrowDown, Enter" still picks the first match.
      const from = this.highlightIsAutomatic ? -1 : this.highlightedIndex
      const next = getChoiceNavigationIndex(key, from, {
        count: options.length + (this.showCreateOption ? 1 : 0),
        isDisabled: index => index < options.length
          ? this.isOptionDisabled(options[index])
          : this.createOptionDisabled
      })
      if (next === null) return

      this.highlightIsAutomatic = false
      this.highlightedIndex = next
      if (next >= 0) this.scrollToHighlighted()
    },
    hoverHighlight (index) {
      this.highlightIsAutomatic = false
      this.highlightedIndex = index
    },
    /** Enter acts on exactly what is highlighted, and on nothing otherwise. */
    activateHighlighted () {
      if (this.isCreateHighlighted) {
        this.createOption(this.searchTerm)
        return
      }

      const option = this.highlightedIndex >= 0 ? this.filteredOptions[this.highlightedIndex] : null
      if (!option || this.isOptionDisabled(option)) return

      if (!this.multiple && this.isSelected(option)) {
        // Enter on the current answer keeps it. Toggling it off from the
        // keyboard would make "type my answer, press Enter" clear it.
        this.searchTerm = ''
        this.closeDropdown()
        return
      }
      this.select(option)
    },
    setupVirtualizer () {
      const scrollEl = this.$refs.scrollRef
      const previousScrollTop = scrollEl?.scrollTop ?? null

      // Restore scroll position after DOM updates (prevents jump on multi-select)
      const restoreScroll = () => {
        if (previousScrollTop === null) return
        this.$nextTick(() => {
          if (this.$refs.scrollRef) {
            this.$refs.scrollRef.scrollTop = previousScrollTop
          }
        })
      }

      if (!scrollEl || !this.filteredOptions?.length) {
        this.virtualizer = null
        return
      }
      
      // Clean up existing virtualizer
      this.virtualizer = null
      
      // Skip virtualization if list fits in visible height
      const maxVisibleHeight = scrollEl.clientHeight || 0
      const estimatedTotal = this.filteredOptions.length * this.estimatedItemSizePx
      if (maxVisibleHeight && estimatedTotal <= maxVisibleHeight) {
        restoreScroll()
        return
      }

      this.virtualizer = useVirtualizer({
        count: this.filteredOptions.length,
        getScrollElement: () => this.$refs.scrollRef,
        estimateSize: () => this.estimatedItemSizePx,
        overscan: 5
      })

      restoreScroll()
    },
    isSelected (value) {
      if (!this.hasSelection) return false

      if (this.emitKey && value !== null && typeof value === 'object' && Object.hasOwn(value, this.emitKey)) {
        value = value[this.emitKey]
      }

      if (this.multiple) {
        return this.modelValue.includes(value)
      }
      return this.modelValue === value
    },
    onFocus(event) {
      if (this.disabled) return
      this.isFocused = true
      this.$emit('focus', event)
    },

    onBlur(event) {
      if (this.disabled) return
      this.isFocused = false
      this.$emit('blur', event)
    },

    toggleDropdown () {
      if (this.disabled) {
        this.isOpen = false
        return
      }
      
      this.isOpen = !this.isOpen
      
      if (!this.isOpen) {
        this.searchTerm = ''
      }
    },
    select (value) {
      if (this.disabled || (this.maxSelectionReached && !this.isSelected(value))) {
        return
      }

      if (!this.multiple) {
        // Close after select
        this.searchTerm = ''
        this.closeDropdown()
      }

      if (this.emitKey) {
        value = value[this.emitKey]
      }

      if (this.multiple) {
        const emitValue = Array.isArray(this.modelValue) ? [...this.modelValue] : []

        if (this.isSelected(value)) {
          // Only remove if clearable or not the last item
          if (this.clearable || emitValue.length > 1) {
            this.$emit('update:modelValue', emitValue.filter((item) => {
              if (this.emitKey) {
                return item !== value
              }
              return item[this.optionKey] !== value && item[this.optionKey] !== value[this.optionKey]
            }))
          }
          return
        }

        emitValue.push(value)
        this.$emit('update:modelValue', emitValue)
      } else {
        // For single select, only change value if it's different or clearable
        if (this.modelValue !== value || this.clearable) {
          this.$emit('update:modelValue', this.modelValue === value && this.clearable ? null : value)
        }
      }
    },
    clear () {
      if (this.disabled) return
      this.$emit('update:modelValue', this.multiple ? [] : null)
      this.focusTrigger()
    },
    clearSearch () {
      if (this.disabled) return
      this.searchTerm = ''
      this.$refs.searchInput?.focus({ preventScroll: true })
    },
    focusTrigger () {
      this.$nextTick(() => {
        if (!this.disabled) this.$refs.trigger?.focus({ preventScroll: true })
      })
    },
    closeDropdown () {
      this.isOpen = false
      this.focusTrigger()
    },
    preventAutoFocusScroll (event) {
      event.preventDefault()
    },
    createOption (newOption) {
      if (this.disabled || this.maxSelectionReached) return
      const text = cleanOptionText(newOption)
      if (!text) return

      // Whatever path got here, an answer that is already an option is that
      // option, never a duplicate of it, and one that is already the answer
      // stays the answer.
      const newItem = {
        name: text,
        value: text,
        id: text
      }
      const existing = findExactOptionIndex(this.optionSearch, text)
      if (existing >= 0 || this.isSelected(newItem)) {
        this.chooseExistingOption(existing >= 0 ? this.data[existing] : newItem)
        return
      }

      this.$emit('update-options', newItem)
      this.select(newItem)
      this.searchTerm = ''
    },
    chooseExistingOption (option) {
      if (!option) return
      if (this.isSelected(option)) {
        this.searchTerm = ''
        if (!this.multiple) this.closeDropdown()
        return
      }
      this.select(option)
      this.searchTerm = ''
    },
    handleButtonKeydown (event) {
      if (this.disabled) return

      // ArrowDown or ArrowUp: Open dropdown and highlight first/last option
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (!this.isOpen) {
          this.isOpen = true
          this.$nextTick(() => {
            this.highlightedIndex = -1
            this.moveHighlight(event.key)
          })
        }
      }
      
      // Space or Enter: Toggle dropdown
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        this.toggleDropdown()
      }
      
      // Escape: Close dropdown
      if (event.key === 'Escape' && this.isOpen) {
        event.preventDefault()
        this.closeDropdown()
      }
    },
    handleSearchClearKeydown (event) {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
    },
    handleSearchKeydown (event) {
      if (['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) {
        event.stopPropagation()
      }
      // Handle arrow keys in search input for option navigation
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        this.flushSearch()
        this.moveHighlight(event.key)
      } else if (event.key === 'Enter') {
        // The Enter that commits an input-method composition belongs to it.
        if (event.isComposing || event.keyCode === 229) return
        event.preventDefault()
        this.flushSearch()
        this.activateHighlighted()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        if (this.searchTerm) {
          this.clearSearch()
        } else {
          this.closeDropdown()
        }
      } else if (event.key === 'Home' || event.key === 'End') {
        // Plain Home/End move the text cursor; with Ctrl/Cmd they move the
        // highlight to the first/last option.
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault()
          this.flushSearch()
          this.moveHighlight(event.key)
        }
      }
    },
    handleDropdownKeydown (event) {
      if (!this.isOpen) return
      if (this.filteredOptions.length === 0 && !this.showCreateOption && !['Escape', 'Tab'].includes(event.key)) return

      // If search input is focused, don't handle arrow keys (let user type)
      if (this.isSearchable && document.activeElement?.tagName === 'INPUT') {
        // Only handle Escape and Enter when search is focused
        if (event.key === 'Escape') {
          event.preventDefault()
          this.closeDropdown()
          return
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          this.activateHighlighted()
          return
        }
        return
      }

      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
        case 'Home':
        case 'End':
          event.preventDefault()
          this.moveHighlight(event.key)
          break
        case 'Enter':
        case ' ':
          event.preventDefault()
          this.activateHighlighted()
          break
        case 'Escape':
          event.preventDefault()
          this.closeDropdown()
          break
        case 'Tab':
          // Allow tab to close dropdown and move focus
          this.isOpen = false
          break
      }
    },
    scrollToHighlighted () {
      this.$nextTick(() => {
        const scrollContainer = this.$refs.scrollRef
        if (!scrollContainer || this.highlightedIndex < 0) return

        if (this.virtualizer && !this.isCreateHighlighted) {
          // For virtualized list, use virtualizer's scrollToIndex
          this.virtualizer.scrollToIndex(this.highlightedIndex, { align: 'center' })
        } else {
          // For non-virtualized list, manually scroll the highlighted element
          // into view. The create row follows the options, outside any
          // virtualized list.
          const highlightedOption = this.isCreateHighlighted
            ? document.getElementById(`${this.scopeId}-create-option`)
            : scrollContainer.querySelectorAll('[role="option"]')[this.highlightedIndex]
          if (highlightedOption && scrollContainer.contains(highlightedOption)) {
            const containerTop = scrollContainer.scrollTop
            const containerBottom = containerTop + scrollContainer.clientHeight
            const optionTop = highlightedOption.offsetTop
            const optionBottom = optionTop + highlightedOption.offsetHeight

            if (optionTop < containerTop) {
              scrollContainer.scrollTop = optionTop
            } else if (optionBottom > containerBottom) {
              scrollContainer.scrollTop = optionBottom - scrollContainer.clientHeight
            }
          }
        }
      })
    }
  }
}
</script>

<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <div
      class="rectangle-outer grid gap-2"
      :style="{ gridTemplateColumns: `repeat(${scaleColumns}, minmax(0, 1fr))` }"
      :id="inputId"
      role="radiogroup"
      :aria-label="fieldAriaLabel($t('forms.scaleInput.group_aria', { min: minScale, max: maxScale }))"
      :aria-required="ariaRequired"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedBy"
    >
      <div
        v-for="(i, index) in scaleList"
        :key="i"
        :class="[
          { 'font-semibold': compVal === i },
          ui.button({ class: props.ui?.slots?.button }),
          compVal !== i ? ui.buttonUnselected({ class: props.ui?.slots?.buttonUnselected }) : '',
          compVal !== i ? ui.buttonHover({ class: props.ui?.slots?.buttonHover }) : ''
        ]"
        class="focus-visible:ring-2 focus-visible:ring-form/100 focus-visible:outline-none"
        :style="btnStyle(i === compVal)"
        role="radio"
        :aria-disabled="disabled ? 'true' : undefined"
        :tabindex="getScaleTabIndex(i)"
        :aria-checked="compVal === i"
        :aria-label="scaleValueAria(i)"
        @click="setScale(i)"
        @keydown="handleKeydown($event, index)"
      >
        {{ formatNumber(i) }}
      </div>
    </div>

    <!--
      Endpoint captions. A bare 1-5 row does not say which end is good, which
      is the whole question a Likert or NPS scale is asking.

      Two shapes, because the grid above wraps past six values. On a single row
      the captions sit under the ends and need say nothing more. Once the scale
      wraps, "the end of the row" is no longer the highest value — on a 0-10 NPS
      scale the row ends at 6 — so the caption names the value it belongs to
      instead of pointing at whatever happens to be underneath it.
    -->
    <div
      v-if="hasEndpointLabels"
      class="mt-1.5 text-xs text-neutral-500"
      aria-hidden="true"
    >
      <div
        v-if="labelsFitEnds"
        class="flex items-start justify-between gap-3"
      >
        <span class="min-w-0 flex-1 text-start">{{ minLabel }}</span>
        <span class="min-w-0 flex-1 text-end">{{ maxLabel }}</span>
      </div>
      <p
        v-else
        class="flex flex-wrap gap-x-3 gap-y-0.5"
      >
        <span v-if="minLabel">{{ formatNumber(scaleList[0]) }} — {{ minLabel }}</span>
        <span v-if="maxLabel">{{ formatNumber(scaleList[scaleList.length - 1]) }} — {{ maxLabel }}</span>
      </p>
    </div>

    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script>
import { inputProps, useFormInput } from "../useFormInput.js"
import { scaleInputTheme } from "~/lib/forms/themes/scale-input.theme.js"
import { AUTO_ADVANCE_FEEDBACK_MS } from "~/lib/forms/focused-auto-next.js"
import { readableTextOn } from '~/lib/forms/readable-text.js'
import { getChoiceNavigationIndex } from '~/lib/forms/choice-navigation.js'
import { scaleValues } from '~/lib/forms/scale-values.js'

// Hard ceiling on how many buttons a single scale may draw. The editor caps
// the authored range well below this; the constant is the last line of defence
// for a form saved before that cap existed.
const MAX_SCALE_STEPS = 100

export default {
  name: "ScaleInput",
  components: { },

  props: {
    ...inputProps,
    minScale: { type: Number, default: 1 },
    maxScale: { type: Number, default: 5 },
    stepScale: { type: Number, default: 1 },
    /** Caption under the lowest value, e.g. "Not at all". */
    minLabel: { type: String, default: '' },
    /** Caption under the highest value, e.g. "Very much". */
    maxLabel: { type: String, default: '' },
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: scaleInputTheme
    })
    return {
      ...formInput,
      props
    }
  },

  data() {
    return {
      autoAdvanceTimer: null,
    }
  },

  computed: {
    scaleList() {
      const min = Number(this.minScale)
      const max = Number(this.maxScale)
      const step = Number(this.stepScale)

      // A field saved with a garbled range must still render something the
      // respondent can answer. Returning an empty list drew a labelled group
      // with no controls in it, which reads as a broken form rather than as a
      // mis-configured one.
      if (!Number.isFinite(min)) return []
      if (!Number.isFinite(max) || max < min) return [min]

      // `step` walks the loop counter. A non-positive one never reaches `max`,
      // so the loop below runs forever and takes the tab with it — reachable
      // from the editor, which lets an author type `-1` into a `min="1"` number
      // input. Treat anything unusable as a single-value scale.
      if (!Number.isFinite(step) || step <= 0) return [min]

      // Bounded independently of the arithmetic: floating-point steps such as
      // 0.1 accumulate error, and one that lands just under `max` on the last
      // iteration would otherwise add an unbounded tail of values.
      return scaleValues(min, max, step, MAX_SCALE_STEPS)
    },
    /**
     * Columns follow the number of values instead of a fixed five. A 1-10
     * scale used to wrap into a row of five and a row of five, and a 1-3 scale
     * drew three buttons squeezed into the left two fifths of the field.
     */
    scaleColumns() {
      const count = this.scaleList.length
      if (count <= 1) return 1
      if (count <= 6) return count
      // Beyond six per row the buttons stop being comfortable tap targets on a
      // phone, so wrap into even rows rather than ever-narrower columns.
      if (count <= 12) return Math.ceil(count / 2)
      return Math.ceil(count / 3)
    },
    hasEndpointLabels() {
      return Boolean(this.minLabel || this.maxLabel)
    },
    /**
     * Whether the first and last values are actually at the start and end of a
     * single row, which is the only case where a caption pinned to the
     * container's edges lands under the value it describes.
     */
    labelsFitEnds() {
      return this.scaleList.length <= this.scaleColumns
    },
    /**
     * The foreground for a selected step, whose background is the form's own
     * colour.
     *
     * Was a fifth hand-rolled copy of the same calculation — a WCAG luminance
     * with a 0.55 threshold, and a comment claiming it was no longer used while
     * `btnStyle` below reads it on every selected step. On the green a customer
     * actually chose it returned white, at 2.27:1.
     */
    textColor() {
      return readableTextOn(this.color, { light: '#FFFFFF', dark: '#000000', darkColor: '#000000' })
    },
  },

  mounted() {
    if (this.compVal && typeof this.compVal === "string") {
      this.compVal = parseInt(this.compVal)
    }
  },

  beforeUnmount() {
    if (this.autoAdvanceTimer) clearTimeout(this.autoAdvanceTimer)
  },

  methods: {
    /**
     * The captions are `aria-hidden`, so the endpoint they describe has to
     * carry its own name — otherwise a screen-reader user hears "1" and "5"
     * with none of the meaning a sighted respondent gets for free.
     */
    scaleValueAria(value) {
      const base = this.$t('forms.scaleInput.value_aria', { value: this.formatNumber(value) })
      const caption = value === this.scaleList[0]
        ? this.minLabel
        : (value === this.scaleList[this.scaleList.length - 1] ? this.maxLabel : '')

      return caption ? `${base} — ${caption}` : base
    },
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
    formatNumber(num) {
      if (Math.floor(num) === num) {
        // return as Integer
        return num
      } else {
        // Fformat to 2 decimal places
        return parseFloat(num.toFixed(2))
      }
    },
    btnStyle(isSelected) {
      if (!isSelected) return {}
      return {
        color: this.textColor,
        backgroundColor: this.color,
      }
    },
    setScale(val) {
      if (this.disabled) {
        return
      }
      if (this.compVal === val) {
        this.compVal = null
      } else {
        this.compVal = val
        if (val !== null && val !== undefined) {
          this.scheduleAutoAdvance()
        }
      }
    },
    handleKeydown(event, currentIndex) {
      if (this.disabled || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return

      const navigationIndex = getChoiceNavigationIndex(event.key, currentIndex, {
        count: this.scaleList.length,
        direction: getComputedStyle(event.currentTarget).direction,
        wrap: false,
      })
      if (navigationIndex !== null) {
        event.preventDefault()
        if (navigationIndex >= 0 && navigationIndex !== currentIndex) this.focusOnScale(navigationIndex)
        return
      }
      let nextIndex = currentIndex

      switch (event.key) {
        case 'Enter':
        case ' ':
          event.preventDefault()
          this.setScale(this.scaleList[currentIndex])
          return
        default: {
          // Handle direct number input
          const inputNum = parseFloat(event.key)
          const scaleIndex = this.scaleList.findIndex(scale => scale === inputNum)
          if (scaleIndex >= 0) {
            event.preventDefault()
            this.setScale(inputNum)
            nextIndex = scaleIndex
          } else {
            return
          }
          break
        }
      }

      // Move focus to the next scale button
      if (nextIndex !== currentIndex) {
        this.focusOnScale(nextIndex)
      }
    },
    focusOnScale(index) {
      // Find the scale element and focus it
      this.$nextTick(() => {
        const scaleElements = this.$el.querySelectorAll('[role="radio"]')
        const scaleElement = scaleElements[index]
        if (scaleElement) {
          scaleElement.focus()
        }
      })
    },
    getScaleTabIndex(scaleValue) {
      if (this.disabled) return '-1'
      // Make the current value focusable, or first scale if no value
      const currentIndex = this.compVal !== null && this.compVal !== undefined 
        ? this.scaleList.findIndex(scale => scale === this.compVal)
        : 0
      const targetIndex = currentIndex >= 0 ? currentIndex : 0
      const thisIndex = this.scaleList.findIndex(scale => scale === scaleValue)
      return thisIndex === targetIndex ? '0' : '-1'
    },
  },
}
</script>

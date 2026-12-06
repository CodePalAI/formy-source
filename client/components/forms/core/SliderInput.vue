<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>
    <div class="flex space-x-2">
      <div class="flex-1 relative">
        <div
          class="font-medium text-sm absolute -top-[6px]"
          :style="labelStyle"
        >
          <div class="">
            {{ compVal }}
          </div>
        </div>
        <input
          :id="id || name"
          ref="range"
          v-model.number="compVal"
          type="range"
          :class="[ui.slider({ class: props.ui?.slots?.slider }), 'slider']"
          :style="{ '--thumb-color': color }"
          :disabled="disabled"
          :aria-valuetext="valueText"
          :aria-required="ariaRequired"
          :aria-invalid="ariaInvalid"
          :aria-describedby="ariaDescribedBy"
          :min="minSlider"
          :max="maxSlider"
          :step="stepSlider"
        >
          <div class="grid grid-cols-3 gap-2 -mt-1">
            <div
              v-for="(i, idx) in sliderLabelsList"
              :key="i.label ?? idx"
              :class="[ui.stepLabel({ class: props.ui?.slots?.stepLabel }), i.style]"
            >
              {{ i.label }}
            </div>
          </div>

          <!--
            Endpoint captions. The numbers above say how far the thumb has
            travelled; these say what the ends mean, which is the question a
            satisfaction or budget slider is actually asking.
          -->
          <div
            v-if="minLabel || maxLabel"
            class="mt-0.5 flex items-start justify-between gap-3 text-xs text-neutral-500"
          >
            <span class="min-w-0 flex-1 text-start">{{ minLabel }}</span>
            <span class="min-w-0 flex-1 text-end">{{ maxLabel }}</span>
          </div>
      </div>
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
import { sliderInputTheme } from "~/lib/forms/themes/slider-input.theme.js"

export default {
  name: "SliderInput",
  components: { },

  props: {
    ...inputProps,
    minSlider: { type: Number, default: 0 },
    maxSlider: { type: Number, default: 50 },
    stepSlider: { type: Number, default: 5 },
    thumbSize: { type: Number, default: 16 },
    /** Caption under the lowest value, e.g. "Not important". */
    minLabel: { type: String, default: '' },
    /** Caption under the highest value, e.g. "Critical". */
    maxLabel: { type: String, default: '' },
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: sliderInputTheme,
      additionalVariants: {
        disabled: props.disabled
      }
    })

    return {
      ...formInput,
      props
    }
  },
  data() {
    return {
      inputWidth: 0,
    }
  },
  computed: {
    labelStyle() {
      const span = this.maxSlider - this.minSlider
      // A degenerate range (min === max, or a max saved below its min) makes
      // this ratio Infinity or negative, which threw the floating value label
      // off the end of the track. Pin it to the start instead.
      const ratio = span > 0
        ? Math.min(Math.max((Number(this.compVal) - this.minSlider) / span, 0), 1)
        : 0
      const width = this.inputWidth || (this.$refs.range ? this.$refs.range.offsetWidth : 0)
      let x = (ratio * (width - this.thumbSize)) + (this.thumbSize / 2)
      if (!Number.isFinite(x) || x < 0) x = 0
      // Formy: Hebrew-only RTL mode. Use logical inset properties so the
      // floating label tracks the slider thumb correctly in both LTR and RTL
      // (under RTL the browser flips `inset-inline-start` to the right edge).
      return {
        insetInlineStart: `${x}px`,
        transform: 'translateX(-50%)',
      }
    },
    /**
     * A range input announces its raw number. At an endpoint that carries a
     * caption the caption is the meaning, and it is `aria-hidden` in the
     * markup, so it has to reach assistive tech from here instead.
     */
    valueText() {
      const value = Number(this.compVal)
      if (this.minLabel && value === Number(this.minSlider)) return `${value} — ${this.minLabel}`
      if (this.maxLabel && value === Number(this.maxSlider)) return `${value} — ${this.maxLabel}`
      return undefined
    },
    sliderLabelsList() {
      const midPoint = (this.maxSlider - this.minSlider) / 2 + this.minSlider
      const formattedMid = Number.isInteger(midPoint) ? midPoint : parseFloat(midPoint.toFixed(2))
      const labels = [
        {
          label: `${this.minSlider}`,
          style: "flex items-center justify-start",
        },
        {
          label: formattedMid,
          style: "flex items-center justify-center",
        },
        {
          label: `${this.maxSlider}`,
          style: "flex items-center justify-end",
        },
      ]
      return labels
    },
  },
  mounted() {
    // Initialize only if no value provided; don't override an existing model value
    if (this.compVal === undefined || this.compVal === null || isNaN(Number(this.compVal))) {
      const initial = (this.modelValue !== undefined && this.modelValue !== null && !isNaN(Number(this.modelValue)))
        ? Number(this.modelValue)
        : 0
      this.compVal = initial
    }
    this.updateInputWidth()
    window.addEventListener('resize', this.updateInputWidth)
  },
  beforeUnmount() {
    window.removeEventListener('resize', this.updateInputWidth)
  },
  methods: {
    updateInputWidth() {
      this.$nextTick(() => {
        this.inputWidth = this.$refs.range ? this.$refs.range.offsetWidth : 0
      })
    }
  }
}
</script>

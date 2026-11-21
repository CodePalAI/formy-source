<template>
  <label
    :id="nativeFor ? `${nativeFor}-label` : undefined"
    :for="nativeFor"
    :class="[ui.label({ class: props.ui?.slots?.label }), visuallyHidden ? 'sr-only' : '']"
  >
    <slot>
      <span>{{ label }}</span>
      <span
        v-if="required"
        :class="ui.requiredDot({ class: props.ui?.slots?.requiredDot })"
        aria-hidden="true"
      >
        <Icon :class="ui.star({ class: props.ui?.slots?.star })" name="i-lucide-asterisk" />
      </span>
    </slot>
  </label>
</template>

<script setup>
import { tv } from "tailwind-variants"
import { inputLabelTheme } from "~/lib/forms/themes/input-label.theme.js"

defineOptions({
  name: "InputLabel"
})

const props = defineProps({
  nativeFor: { type: String, default: null },
  uppercaseLabels: { type: Boolean, default: false },
  required: { type: Boolean, default: false },
  label: { type: String, required: true },
  theme: { type: String, default: 'default' },
  size: { type: String, default: 'md' },
  // InputWrapper always passes this. Leaving it undeclared made it fall through
  // to the <label> as an invalid `presentation="classic"` HTML attribute *and*
  // dropped it from the tv() call below, so the theme's `focused` compound
  // variants never applied and focused-form labels rendered one size too small.
  presentation: { type: String, default: 'classic' },
  /**
   * Hide the label from sight without hiding it from assistive technology.
   *
   * "Hide the field name" is a *visual* setting: the owner wants a bare box,
   * usually because the question is asked in a text block above it. Rendering
   * nothing at all satisfies that and also strips the field of its accessible
   * name, so a screen reader announces an unlabelled edit box and, on a select,
   * an unnamed button. `sr-only` is the whole difference between "do not draw
   * this" and "this question does not exist".
   */
  visuallyHidden: { type: Boolean, default: false },
  ui: {type: Object, default: () => ({})}
})

// OPTIMIZED: Single computed following Nuxt UI pattern
const ui = computed(() => {
  return tv(inputLabelTheme, props.ui)({
    theme: props.theme,
    size: props.size,
    uppercaseLabels: props.uppercaseLabels,
    presentation: props.presentation
  })
})
</script>

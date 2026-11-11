<template>
  <UButton
    color="form"
    :type="nativeType"
    :disabled="isBusy || disabled ? true : null"
    :aria-busy="isBusy ? 'true' : null"
    :loading="loading"
    :class="['btn', buttonClass]"
    :style="accent.style"
    :size="buttonSize"
    :icon="icon"
  >
    <slot />
  </UButton>
</template>

<script setup>
import { filledControlTheme } from '~/lib/forms/readable-text.js'
const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  nativeType: {
    type: String,
    default: "submit",
  },
  loading: {
    type: Boolean,
    default: false,
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  icon: {
    type: String,
    default: null,
  },
})

// The public form is server-rendered, and until Vue hydrates it a press on
// this button reaches no handler. Rendering it disabled and busy until it is
// mounted says so, and stops an early press, or an Enter in a field, from
// submitting the bare HTML form. The server and the hydrating client render
// the same disabled button, so hydration does not mismatch.
const isMounted = ref(false)
onMounted(() => {
  isMounted.value = true
})
const isBusy = computed(() => props.loading || !isMounted.value)

// The form owner picks one colour; this decides what a *button* made of it
// should look like. `filledControlTheme` deepens it just far enough that a
// white label reads on it (see lib/forms/readable-text.js) and hands back both
// the repaint and the matching label colour, so the two can never disagree.
const accent = computed(() => filledControlTheme(props.form.color))

const buttonClass = computed(() => {
  const classes = [
    accent.value.textClass,
    // Formy: subtle lift + shadow on hover for a more tactile submit action.
    // The button base already transitions transform/shadow via the design
    // system `t-fast` utility, and the global reduced-motion guard disables
    // the movement for users who prefer less motion.
    'hover:-translate-y-0.5 active:translate-y-0 hover:shadow-lg',
    // Nuxt UI sizes buttons on its own scale while the fields use this
    // project's, and the two do not meet: on a default form the button that
    // submits it came out 34px tall in 13px text, under 40px fields set in
    // 15px. The most important control on the page was the smallest thing on
    // it, and on a phone it sat below the 44px both Apple and Android ask for.
    'min-h-11 text-[15px]',
  ]
  
 
  // Add border radius classes
  if (props.form.border_radius) {
    const radiusClasses = {
      'none': 'rounded-none',
      'full': 'rounded-full'
    }
    if (radiusClasses[props.form.border_radius]) {
      classes.push(radiusClasses[props.form.border_radius])
    }
  }
  
  return classes
})

const buttonSize = computed(() => {
  return {
    'sm': 'md',
    'md': 'lg',
    'lg': 'xl'
  }[props.form.size]
})

</script>

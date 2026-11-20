<template>
  <UButton
    :to="targetLink"
    color="form"
    :label="props.label"
    trailing-icon="i-heroicons-arrow-up-right-20-solid"
    class="hover:no-underline hover:shadow-lg hover:scale-105 transition-all powered-by-button"
    :class="textColorClass"
    size="sm"
    target="_blank"
  /> 
</template>

<script setup>
import { readableTextOn } from '~/lib/forms/readable-text.js'
import { madeWithFormyUrl } from '~/lib/forms/made-with-formy.js'
const runtimeConfig = useRuntimeConfig()

const props = defineProps({
  // The presented form, so the link can name it (utm_campaign=form_<id>).
  form: {
    type: Object,
    default: null
  },
  label: {
    type: String,
    default: 'נוצר עם Formy'
  },
  color: {
    type: String,
    default: '#3B82F6' // Default blue
  }
})

const targetLink = computed(() => madeWithFormyUrl(runtimeConfig.public.appUrl, 'focused', props.form))

const textColorClass = computed(() =>
  // Was a fourth hand-rolled brightness calculation, using the YIQ formula
  // rather than WCAG luminance and a threshold of 150. On the green a customer
  // actually chose it returned white, at 2.27:1.
  readableTextOn(props.color, {
    light: 'text-white hover:text-white',
    dark: 'text-black hover:text-black',
    darkColor: '#000000',
    fallback: 'text-white hover:text-white',
  }),
)
</script>

<style>
.powered-by-button, .powered-by-button span {
  font-family: Inter, sans-serif !important;
}
</style>

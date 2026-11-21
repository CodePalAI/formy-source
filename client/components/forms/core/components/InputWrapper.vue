<template>
  <div
    :class="wrapperClasses"
    :style="inputStyle"
    :dir="direction"
  >
    <slot name="label">
      <VTransition name="fadeHeight">
      <InputLabel
        v-if="label"
        :label="label"
        :required="required"
        :native-for="id ? id : name"
        :uppercase-labels="uppercaseLabels"
        :theme="theme"
        :size="size"
        :presentation="presentationStyle"
        :visually-hidden="hideFieldName"
        :ui="ui?.label"
      />
      </VTransition>
    </slot>
    
    <div
      v-if="showHelp && helpPosition === 'above_input'"
      :id="helpId"
      class="contents"
    >
      <slot name="help">
        <VTransition name="fadeHeight">
          <InputHelp
            :help="help"
            :help-classes="ui.help({ class: props.ui?.slots?.help })"
          >
            <template #after-help v-if="!!$slots['bottom_after_help']">
              <slot name="bottom_after_help" />
            </template>
          </InputHelp>
        </VTransition>
      </slot>
    </div>
    <template v-if="media && media.url">
      <div :class="ui.media({ class: props.ui?.slots?.media })">
        <BlockMediaLayout
          :image="media"
          :fallback-height="''"
          :class="ui.mediaComponent({ class: props.ui?.slots?.mediaComponent })"
          :img-class="ui.mediaImg({ class: props.ui?.slots?.mediaImg })"
        />
      </div>
    </template>

    <slot />

    <div
      v-if="showHelp && helpPosition === 'below_input'"
      :id="helpId"
      class="contents"
    >
      <slot name="help">
        <VTransition name="fadeHeightDown">
          <InputHelp
            :help="help"
            :help-classes="ui.help({ class: props.ui?.slots?.help })"
          >
            <template #after-help v-if="!!$slots['bottom_after_help']">
              <slot name="bottom_after_help" />
            </template>
          </InputHelp>
        </VTransition>
      </slot>
    </div>
    <slot name="error">
      <VTransition name="fadeHeightDown">
      <has-error
        v-if="hasValidation && form"
        :id="errorId"
        :form="form"
        :field-id="name"
        :field-name="label"
        :error-classes="ui.error({ class: props.ui?.slots?.error })"
      />
    </VTransition>
    </slot>
  </div>
</template>

<script setup>
import { computed, inject, ref } from 'vue'
import InputLabel from './InputLabel.vue'
import InputHelp from './InputHelp.vue'
import {twMerge} from "tailwind-merge"
import { tv } from "tailwind-variants"
import { inputWrapperTheme } from "~/lib/forms/themes/input-wrapper.theme.js"
import BlockMediaLayout from '~/components/open/forms/components/BlockMediaLayout.vue'
import { useFormDirection } from '~/composables/useFormDirection'

const props = defineProps({
  id: { type: String, required: false },
  name: { type: String, required: false },
  label: { type: String, required: false },
  form: { type: Object, required: false },
  wrapperClass: { type: String, required: false },
  inputStyle: { type: Object, required: false },
  help: { type: String, required: false },
  helpPosition: { type: String, default: 'below_input' },
  // Inline checkbox/switch layouts own the helper's placement and ID.
  showHelp: { type: Boolean, default: true },
  uppercaseLabels: { type: Boolean, default: true },
  hideFieldName: { type: Boolean, default: true },
  required: { type: Boolean, default: false },
  hasValidation: { type: Boolean, default: true },
  media: { type: Object, default: null },
  // Theme configuration as strings for tailwind-variants
  theme: {type: String, default: 'default'},
  size: {type: String, default: 'md'}, 
  borderRadius: {type: String, default: 'small'},
  ui: {type: Object, default: () => ({})}
})

// The enclosing form's direction (an English form previewed inside the Hebrew
// editor is LTR), otherwise the app's.
const { direction } = useFormDirection()
const inputId = computed(() => props.id || props.name)
const helpId = computed(() => inputId.value ? `${inputId.value}-help` : undefined)
const errorId = computed(() => `${inputId.value}-error`)

const injectedPresentationStyle = computed(() => {
  return inject('formPresentationStyle', ref('classic'))?.value || 'classic'
})

// OPTIMIZED: Single computed following Nuxt UI pattern
const ui = computed(() => {
  return tv(inputWrapperTheme, props.ui)({
    size: props.size,
    borderRadius: props.borderRadius,
    mediaStyle: 'intrinsic',
    presentation: injectedPresentationStyle.value
  })
})

// Wrapper classes with twMerge operation - makes sense as computed property
const wrapperClasses = computed(() => twMerge(ui.value.wrapper(), props.wrapperClass))

const presentationStyle = computed(() => injectedPresentationStyle.value)
</script>

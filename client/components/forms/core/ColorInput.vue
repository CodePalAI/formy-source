<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <span />
    </template>

    <div class="flex items-center">
      <!--
        aria-label rather than only <label for>: consumers frequently override
        the #label slot with rich markup, which leaves the swatch unnamed.
      -->
      <input
        :id="id ? id : name"
        v-model="compVal"
        :disabled="disabled ? true : null"
        type="color"
        class="me-2 h-8 w-10 cursor-pointer rounded border border-ink-300 bg-white p-0.5"
        :name="name"
        :aria-label="label || name"
        :aria-required="ariaRequired"
        :aria-invalid="ariaInvalid"
        :aria-describedby="ariaDescribedBy"
        @keydown.enter="onEnterPress"
      >
      <slot name="label">
        <InputLabel
          :label="label"
          :required="required"
          :theme="theme"
          :native-for="id ? id : name"
          :visually-hidden="hideFieldName"
        />
      </slot>
    </div>

    <template #help>
      <slot name="help" />
    </template>

    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script setup>
import { inputProps, useFormInput } from "../useFormInput.js"
import { colorInputTheme } from "~/lib/forms/themes/color-input.theme.js"

const props = defineProps({
  ...inputProps,
  preventEnter: { type: Boolean, default: true }
})

const emit = defineEmits(['update:modelValue', 'focus', 'blur'])

const { compVal, inputWrapperProps, ariaInvalid, ariaDescribedBy, ariaRequired } = useFormInput(props, { emit }, {
  variants: colorInputTheme
})

const onEnterPress = (event) => {
  if (props.preventEnter) {
    event.preventDefault()
    return false
  }
}
</script>

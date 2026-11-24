<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <textarea
      :id="id ? id : name"
      v-model="compVal"
      :required="required ? true : null"
      :disabled="disabled ? true : null"
      :dir="resolvedDir"
      :class="ui.input({ class: props.ui?.slots?.input })"
      :name="name"
      :style="inputStyle"
      :placeholder="placeholder"
      :maxlength="maxCharLimit"
      :aria-describedby="ariaDescribedBy"
      :aria-invalid="ariaInvalid"
      @keydown.enter="onEnterPress"
    />

    <template
      v-if="$slots.help"
      #help
    >
      <slot name="help" />
    </template>

    <template
      v-if="maxCharLimit && showCharLimit"
      #bottom_after_help
    >
      <CharacterCount
        :used="charCount"
        :limit="maxCharLimit"
        :help-classes="ui.help({ class: props.ui?.slots?.help })"
      />
    </template>

    <template
      v-if="$slots.error"
      #error
    >
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script>
import {inputProps, useFormInput} from "../useFormInput.js"
import { textAreaInputTheme } from "~/lib/forms/themes/text-area-input.theme.js"
import { useFormDirection } from '~/composables/useFormDirection'
import { inputDir } from '~/lib/bidi.js'

export default {
  name: "TextAreaInput",
  components: {},
  mixins: [],

  props: {
    ...inputProps,
    maxCharLimit: {type: Number, required: false, default: null},
    preventEnter: {type: Boolean, default: false},
    // Force a direction for inherently left-to-right content (code, recipient
    // lists). Otherwise the text follows its own content once typed and the
    // enclosing form's (or the app's) direction while empty.
    dir: {type: String, default: null},
  },

  setup(props, context) {
    const { direction } = useFormDirection()

    const formInput = useFormInput(props, context, {
      variants: textAreaInputTheme
    })

    const onEnterPress = (event) => {
      // Command+Enter (Mac) or Ctrl+Enter (Windows/Linux) emits input-filled event
      if (event.metaKey || event.ctrlKey) {
        event.preventDefault()
        context.emit('input-filled')
        return false
      }
      
      // Regular Enter behavior
      if (props.preventEnter) {
        event.preventDefault()
        return false
      }
    }

    return {
      ...formInput,
      onEnterPress,
      direction,
      props
    }
  },

  computed: {
    resolvedDir() {
      return inputDir({ dir: this.dir, value: this.compVal, fallback: this.direction })
    },
    charCount() {
      return this.compVal ? this.compVal.length : 0
    },
  },
}
</script>

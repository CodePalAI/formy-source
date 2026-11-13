<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <div class="relative flex w-full">
      <input
        :id="id ? id : name"
        v-model="compVal"
        :disabled="disabled ? true : null"
        :required="required ? true : null"
        :dir="resolvedDir"
        :type="nativeType"
        :autocomplete="autocomplete"
        :inputmode="inputmode"
        :autocapitalize="autocapitalize"
        :spellcheck="spellcheck"
        :aria-invalid="hasError ? 'true' : null"
        :aria-describedby="ariaDescribedBy"
        :pattern="pattern"
        :style="inputStyle"
        :class="ui.input({ class: props.ui?.slots?.input })"
        :name="name"
        :accept="accept"
        :placeholder="placeholder"
        :min="min"
        :max="max"
        :step="step"
        :maxlength="maxCharLimit"
        @change="onChange"
        @keydown.enter="onEnterPress"
        @focus="onFocus"
        @blur="onBlur"
      >
      <div
        v-if="$slots.trailing"
        class="absolute inset-y-0 end-0 flex items-center pe-1"
      >
        <slot name="trailing" />
      </div>
    </div>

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
import { textInputTheme } from "~/lib/forms/themes/text-input.theme.js"
import { useFormDirection } from '~/composables/useFormDirection'
import { inputDir } from '~/lib/bidi.js'

export default {
  name: "TextInput",
  components: {},

  props: {
    ...inputProps,
    nativeType: {type: String, default: "text"},
    accept: {type: String, default: null},
    min: {type: Number, required: false, default: null},
    max: {type: Number, required: false, default: null},
    step: {type: [Number, String], default: null},
    autocomplete: {type: [Boolean, String, Object], default: null},
    inputmode: {type: String, default: null},
    autocapitalize: {type: String, default: null},
    spellcheck: {type: [Boolean, String], default: null},
    maxCharLimit: {type: Number, required: false, default: null},
    pattern: {type: String, default: null},
    preventEnter: {type: Boolean, default: null},
    // Allow callers to force a specific text direction on the input
    // (e.g. computed fields display numeric / arithmetic output that
    // must stay LTR even inside an RTL form). When omitted, see
    // `resolvedDir`.
    dir: {type: String, default: null},
  },

  setup(props, context) {
    const { direction } = useFormDirection()
    const formSubmitOnEnter = inject('formSubmitOnEnter', false)

    const formInput = useFormInput(
      props,
      context,
      {
        formPrefixKey: props.nativeType === "file" ? "file-" : null,
        variants: textInputTheme
      },
    )

    const onChange = (event) => {
      if (props.nativeType !== "file") return

      const file = event.target.files[0]
       
      props.form[props.name] = file
    }

    const onEnterPress = (event) => {
      if (event.isComposing) return
      if (props.preventEnter ?? !unref(formSubmitOnEnter)) {
        event.preventDefault()
      }
      context.emit('input-filled')
      return false
    }

    return {
      ...formInput,
      onEnterPress,
      onChange,
      direction,
      props
    }
  },
  computed: {
    // An explicit `dir` wins; an email, password, URL, phone, number or
    // date type is LTR; free text follows its own content once typed and
    // the enclosing form's (or the app's) direction while empty.
    resolvedDir() {
      return inputDir({ dir: this.dir, type: this.nativeType, value: this.compVal, fallback: this.direction })
    },
    charCount() {
      return this.compVal ? this.compVal.length : 0
    },
  },
}
</script>

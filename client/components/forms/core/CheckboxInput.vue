<template>
  <InputWrapper v-bind="inputWrapperProps" :show-help="false">
    <template #label>
      <span />
    </template>

    <div class="flex space-x-2 items-center">
      <VCheckbox
        :id="id ? id : name"
        v-model="compVal"
        :value="value"
        :disabled="disabled ? true : null"
        :required="required"
        :name="name"
        :color="color"
        :aria-invalid="ariaInvalid"
        :aria-describedby="ariaDescribedBy"
      />
      <div>
        <div
          v-if="helpPosition === 'above_input'"
          :id="helpId"
          class="contents"
        >
          <slot name="help">
            <InputHelp
              :help="help"
              :help-classes="ui.help({ class: props.ui?.slots?.help })"
            >
              <template #after-help>
                <slot name="bottom_after_help" />
              </template>
            </InputHelp>
          </slot>
        </div>
        <slot name="label">
          <!--
            The tick box and this label are two separate targets, and the label
            was a single 15px line — the smallest thing to aim at on a form
            whose whole purpose is agreeing to something. `min-h-6` gives it
            the 24px WCAG 2.2 asks for without moving the text.
          -->
          <InputLabel
            :label="label"
            :required="required"
            :theme="theme"
            :native-for="id ? id : name"
            :visually-hidden="hideFieldName"
            :ui="{ slots: { label: 'inline-flex min-h-6 items-center' } }"
          />
        </slot>
        <div
          v-if="helpPosition === 'below_input'"
          :id="helpId"
          class="contents"
        >
          <slot name="help">
            <InputHelp
              :help="help"
              :help-classes="ui.help({ class: props.ui?.slots?.help })"
            >
              <template #after-help>
                <slot name="bottom_after_help" />
              </template>
            </InputHelp>
          </slot>
        </div>
      </div>
    </div>

    <template #error>
      <slot name="error" />
    </template>
  </InputWrapper>
</template>

<script>
import { inputProps, useFormInput } from '../useFormInput.js'
import VCheckbox from './components/VCheckbox.vue'
import { checkboxInputTheme } from "~/lib/forms/themes/checkbox-input.theme.js"

export default {
  name: 'CheckboxInput',

  components: {VCheckbox },
  props: {
    ...inputProps,
    value: { type: [Boolean, String, Number, Object], required: false },
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: checkboxInputTheme
    })
    return {
      ...formInput,
      props
    }
  },

  mounted() {
    if (!this.compVal)
      this.compVal = false
  },
}
</script>

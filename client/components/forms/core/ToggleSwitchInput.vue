<template>
  <input-wrapper v-bind="inputWrapperProps" :show-help="false">
    <template #label>
      <span />
    </template>

    <div class="flex space-x-2 items-center">
      <!--
        The switch track is only 20px tall, below the WCAG 2.5.8 (AA) 24px
        minimum. The ::before overlay grows the pointer target to 24px without
        changing the visual size of the control or the row's rhythm.
      -->
      <USwitch
        :id="id ? id : name"
        v-model="compVal"
        :aria-label="label || name"
        :required="required"
        :aria-invalid="ariaInvalid"
        :aria-describedby="ariaDescribedBy"
        :disabled="disabled ? true : null"
        :style="colorStyle"
        :ui="{
          base: 'relative data-[state=checked]:bg-[var(--form-color,#3B82F6)] focus-visible:outline-[var(--form-color,#3B82F6)] before:absolute before:start-0 before:top-1/2 before:h-6 before:w-full before:-translate-y-1/2 before:content-[\'\']'
        }"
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
          <InputLabel
            :label="label"
            :required="required"
            :theme="theme"
            :native-for="id ? id : name"
            :visually-hidden="hideFieldName"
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
  </input-wrapper>
</template>

<script>
import {inputProps, useFormInput} from "../useFormInput.js"
import InputHelp from "~/components/forms/core/components/InputHelp.vue"
import { toggleSwitchInputTheme } from "~/lib/forms/themes/toggle-switch-input.theme.js"

export default {
  name: "ToggleSwitchInput",

  components: {InputHelp},
  props: {
    ...inputProps,
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: toggleSwitchInputTheme
    })

    const colorStyle = computed(() => ({
      '--form-color': props.color
    }))

    return {
      ...formInput,
      colorStyle,
      props
    }
  },

  mounted() {
    if (typeof this.compVal !== 'boolean') {
      this.compVal = !!this.compVal
    }
  },
}
</script>

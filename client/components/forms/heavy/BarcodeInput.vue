<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>

    <div
      v-if="isScanning && !disabled"
      class="relative w-full"
    >
      <ClientOnly>
      <CameraUpload
        :is-barcode-mode="true"
        :decoders="decoders"
        @stop-webcam="stopScanning"
        @barcode-detected="handleBarcodeDetected"
      />
      </ClientOnly>
    </div>

    <div
      v-else-if="compVal"
      :id="inputId"
      role="group"
      :aria-label="fieldAriaLabel($t('forms.barcodeInput.valueLabel'))"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedBy"
      class="flex items-center justify-between border border-neutral-300 dark:border-neutral-600 w-full bg-white text-neutral-700 dark:bg-notion-dark-light dark:text-neutral-300 rounded-lg px-4 py-2"
    >
      <div class="flex-1 break-all">
        {{ compVal }}
      </div>
      <button
        v-if="!disabled"
        type="button"
        :aria-label="fieldAriaLabel($t('forms.barcodeInput.clearValue'))"
        class="grid min-h-11 min-w-11 shrink-0 place-items-center text-neutral-500 hover:text-neutral-700 dark:text-neutral-300 dark:hover:text-neutral-100"
        @click="clearValue"
      >
        <Icon
          name="i-heroicons-x-mark-20-solid"
          class="h-5 w-5"
          aria-hidden="true"
        />
      </button>
    </div>
          
    <div
      v-else
      :style="inputStyle"
      :class="[ui.container({ class: props.ui?.slots?.container }), { 'cursor-pointer': !disabled }]"
      :id="inputId"
      :tabindex="disabled ? undefined : 0"
      :role="disabled ? 'group' : 'button'"
      :aria-label="fieldAriaLabel($t(disabled ? 'forms.barcodeInput.valueLabel' : 'forms.barcodeInput.openCameraAria'), !disabled)"
      :aria-invalid="ariaInvalid"
      :aria-describedby="ariaDescribedBy"
      @click="startScanning"
      @keydown.enter.self="handleKeyPress"
      @keydown.space.self="handleKeyPress"
    >
      <div class="flex w-full items-center justify-center">
        <div class="text-center">
          <template v-if="!compVal && !isScanning">
            <div class="text-neutral-500 w-full flex justify-center">
              <Icon
                name="i-material-symbols-barcode-scanner-rounded"
                class="w-6 h-6"
                aria-hidden="true"
              />
            </div>

            <p class="mt-2 text-sm text-neutral-500 font-medium select-none">
              {{ $t(disabled ? 'forms.barcodeInput.noValue' : 'forms.barcodeInput.clickToOpenCamera') }}
            </p>
          </template>
        </div>
      </div>
    </div>
    
    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>

<script>
import { inputProps, useFormInput } from '../useFormInput.js'
import CameraUpload from './components/CameraUpload.vue'
import { fileInputTheme } from '~/lib/forms/themes/file-input.theme.js'

export default {
  name: 'BarcodeInput',
  components: { CameraUpload },

  props: {
    ...inputProps,
    decoders: {
      type: Array,
      default: () => []
    },
    preventEnter: {type: Boolean, default: true},
  },

  setup(props, context) {
    const formInput = useFormInput(props, context, {
      variants: fileInputTheme
    })
    return {
      ...formInput,
      props
    }
  },

  data: () => ({
    isScanning: false
  }),

  watch: {
    disabled(disabled) {
      if (disabled) this.stopScanning()
    }
  },

  beforeUnmount() {
    this.stopScanning()
  },

  methods: {
    handleKeyPress(event) {
      if (this.disabled || (event.key === 'Enter' && !this.preventEnter)) return
      event.preventDefault()
      this.startScanning()
    },
    startScanning() {
      if (this.disabled) return
      this.isScanning = true
    },

    stopScanning() {
      this.isScanning = false
    },

    handleBarcodeDetected(code) {
      if (this.disabled || !this.isScanning) return
      this.compVal = code
      this.stopScanning()
    },

    clearValue() {
      if (this.disabled) return
      this.compVal = null
    }
  }
}
</script>

<style scoped>
video {
  /* Ensure the video displays properly */
  max-width: 100%;
  height: auto;
}
</style> 

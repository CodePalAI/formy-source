<template>
  <FocusScope as-child loop :trapped="!pickerOpen">
    <div v-bind="$attrs">
      <slot />
    </div>
  </FocusScope>
</template>

<script setup>
import { FocusScope } from 'reka-ui'
import { useScrollLock } from '@vueuse/core'

defineOptions({ inheritAttrs: false })
// Changing DialogRoot.modal remounts the draft. Keep the surface mounted and
// release only its focus trap while Google's separate dialog owns interaction.
const pickerOpen = inject('googleSheetsPickerOpen', ref(false))
const scrollLocked = useScrollLock(import.meta.client ? document.body : null)
onMounted(() => { scrollLocked.value = true })
</script>

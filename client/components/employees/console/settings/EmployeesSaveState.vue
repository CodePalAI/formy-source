<template>
  <span class="inline-flex min-h-5 min-w-[7rem] items-center gap-1.5 text-sm" aria-live="polite">
    <Transition name="emp-save">
      <span v-if="visible === 'saved'" key="saved" class="inline-flex items-center gap-1 text-[var(--color-state-done)]">
        <UIcon name="i-heroicons-check" class="h-4 w-4" aria-hidden="true" />
        {{ t('employees.settings.saved') }}
      </span>
      <span v-else-if="visible === 'error'" key="error" class="text-[var(--color-state-danger)]">{{ errorText || t('employees.settings.save_error') }}</span>
    </Transition>
  </span>
</template>

<script setup>
/**
 * "נשמר", beside the save button, in a slot that is always there: saving
 * never shifts the layout, and the word fades after a moment.
 */
import { onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  state: { type: String, default: 'idle' },
  errorText: { type: String, default: '' },
})

const { t } = useI18n()
const visible = ref(null)
let timer = null

watch(() => props.state, (state) => {
  clearTimeout(timer)
  if (state === 'saved') {
    visible.value = 'saved'
    timer = setTimeout(() => {
      visible.value = null
    }, 2600)
  } else if (state === 'error') {
    visible.value = 'error'
  } else if (state === 'saving') {
    visible.value = null
  }
})

onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.emp-save-enter-active,
.emp-save-leave-active {
  transition: opacity var(--dur) var(--ease-out);
}

.emp-save-enter-from,
.emp-save-leave-to {
  opacity: 0;
}
</style>

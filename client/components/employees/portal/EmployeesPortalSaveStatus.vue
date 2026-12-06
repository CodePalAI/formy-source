<template>
  <p
    class="save-status"
    :data-state="state"
  >
    <span
      class="save-status__visible"
      aria-hidden="true"
    >
      <UIcon
        v-if="state === 'saved'"
        name="i-heroicons-check-16-solid"
        class="size-4"
      />
      <UIcon
        v-else-if="state === 'error'"
        name="i-heroicons-exclamation-triangle-16-solid"
        class="size-4"
      />
      {{ visibleText }}
    </span>
    <span
      class="sr-only"
      aria-live="polite"
    >{{ liveText }}</span>
  </p>
</template>

<script setup>
/**
 * The autosave line: "שומרים…" while a draft is on its way, "נשמר" once it
 * is kept. Only "נשמר" and a failure reach the live region, and a repeated
 * "נשמר" does not re-announce, so a screen reader hears it once rather than
 * after every pause in typing.
 */
import { computed, ref, watch } from 'vue'

const props = defineProps({
  state: { type: String, default: 'idle' },
})

const { t } = useI18n()
const liveText = ref('')

const visibleText = computed(() => ({
  saving: t('employees.portal.save.saving'),
  saved: t('employees.portal.save.saved'),
  error: t('employees.portal.save.failed'),
}[props.state] ?? ''))

watch(() => props.state, (state) => {
  if (state === 'saved') liveText.value = t('employees.portal.save.saved')
  else if (state === 'error') liveText.value = t('employees.portal.save.failed')
})
</script>

<style scoped>
.save-status {
  min-block-size: 20px;
  margin: 0;
  color: var(--color-ink-500);
  font-size: var(--text-sm);
}

.save-status__visible {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.save-status[data-state='saved'] {
  color: var(--color-state-done);
}

.save-status[data-state='error'] {
  color: var(--color-state-danger);
}
</style>

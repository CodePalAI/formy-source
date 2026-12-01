<template>
  <p
    role="status"
    class="px-2 text-sm leading-6 text-neutral-700 dark:text-neutral-200"
    :class="needsCheck ? 'mt-1' : ''"
    data-testid="israeli-id-hint"
    :data-field-id="fieldId"
  >
    <template v-if="needsCheck">
      {{ t('forms.israeli_id_hint') }}
    </template>
  </p>
</template>

<script setup>
import { israeliIdNeedsCheck } from '~/lib/forms/israeli-id-field.js'

const props = defineProps({
  fieldId: { type: String, required: true },
  value: { type: [String, Number], default: null },
})
const { t } = useI18n()
// The region stays in the page so a screen reader announces the note when it appears.
const needsCheck = computed(() => israeliIdNeedsCheck(props.value))
</script>

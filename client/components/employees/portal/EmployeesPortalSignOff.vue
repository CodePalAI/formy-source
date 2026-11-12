<template>
  <section
    v-if="needs.confirm || needs.signature"
    class="signoff"
    :aria-labelledby="titleId"
  >
    <h2
      :id="titleId"
      class="signoff__title"
    >
      {{ needs.signature ? t('employees.portal.signoff.sign_title') : t('employees.portal.signoff.confirm_title') }}
    </h2>
    <EmployeesPortalField
      v-if="needs.confirm"
      :field="confirmField"
      :input-id="`${idPrefix}-confirmed`"
      :model-value="modelValue.confirmed === true"
      :error="errors.confirmed ? t('employees.fields.errors.confirm') : null"
      :disabled="disabled"
      @update:model-value="update({ confirmed: $event })"
    />
    <EmployeesPortalSignaturePad
      v-if="needs.signature"
      :id="`${idPrefix}-signature`"
      :model-value="modelValue.signature"
      :error="errors.signature ? t('employees.fields.errors.signature') : null"
      :disabled="disabled"
      @update:model-value="update({ signature: $event })"
    />
  </section>
</template>

<script setup>
/**
 * The end of a step that asks for it: the declaration to tick (the station's
 * consent text, or the plain "read and confirm") and/or the drawn signature.
 */
import { computed, useId } from 'vue'
import EmployeesPortalField from '~/components/employees/portal/EmployeesPortalField.vue'
import EmployeesPortalSignaturePad from '~/components/employees/portal/EmployeesPortalSignaturePad.vue'

const props = defineProps({
  needs: { type: Object, required: true },
  consentText: { type: String, default: null },
  modelValue: { type: Object, default: () => ({ confirmed: false, signature: null }) },
  errors: { type: Object, default: () => ({}) },
  idPrefix: { type: String, required: true },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const titleId = useId()

const confirmField = computed(() => ({
  id: 'confirmed',
  type: 'checkbox',
  name: props.consentText?.trim() || t('employees.signature_mode.confirm'),
  required: true,
}))

function update(patch) {
  emit('update:modelValue', { ...props.modelValue, ...patch })
}
</script>

<style scoped>
.signoff {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-block-start: 28px;
  padding-block-start: 22px;
  border-block-start: 1px solid var(--color-edge);
}

.signoff__title {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-lg);
  font-weight: var(--weight-semibold);
}
</style>

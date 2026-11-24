<template>
  <div class="mb-4">
    <div class="flex items-center justify-between gap-2 mb-1">
      <label class="text-sm font-medium text-neutral-700">
        {{ label }}
        <span
          v-if="required"
          class="text-red-500"
        >*</span>
      </label>
      <UButtonGroup size="xs">
        <UButton
          :color="isField ? 'neutral' : 'primary'"
          :variant="isField ? 'outline' : 'solid'"
          @click.prevent="setSource('fixed')"
        >
          ערך קבוע
        </UButton>
        <UButton
          :color="isField ? 'primary' : 'neutral'"
          :variant="isField ? 'solid' : 'outline'"
          @click.prevent="setSource('field')"
        >
          שדה מהטופס
        </UButton>
      </UButtonGroup>
    </div>

    <SelectInput
      v-if="isField"
      :model-value="mapping.field_id || null"
      :name="`${name}_field`"
      :options="fieldOptions"
      option-key="id"
      display-key="name"
      emit-key="id"
      :placeholder="fieldPlaceholder"
      :required="required"
      wrapper-class="mb-0"
      @update:model-value="value => update({ source: 'field', field_id: value, value: null })"
    />
    <TextInput
      v-else
      :model-value="mapping.value ?? ''"
      :name="`${name}_value`"
      :dir="dir"
      :placeholder="placeholder"
      :required="required"
      wrapper-class="mb-0"
      @update:model-value="value => update({ source: 'fixed', value, field_id: null })"
    />

    <p
      v-if="missing"
      class="text-xs text-red-500 mt-1"
    >
      השדה שנבחר כבר לא קיים בטופס. בחרו שדה אחר לפני הפעלת האינטגרציה.
    </p>
    <InputHelp v-else-if="help">
      {{ help }}
    </InputHelp>
  </div>
</template>

<script setup>
import { computed } from 'vue'

/**
 * One Morning document value: a constant the admin typed, or a form field.
 *
 * Field selections are stored by id, never by label. A label-based mapping
 * silently re-points at a different question the moment someone renames a
 * field, and on a document that cannot be edited afterwards that mistake is
 * permanent.
 */
const props = defineProps({
  modelValue: { type: Object, default: null },
  name: { type: String, required: true },
  label: { type: String, required: true },
  fieldOptions: { type: Array, default: () => [] },
  required: { type: Boolean, default: false },
  placeholder: { type: String, default: '' },
  fieldPlaceholder: { type: String, default: 'בחרו שדה' },
  help: { type: String, default: '' },
  dir: { type: String, default: null },
})

const emit = defineEmits(['update:modelValue'])

const mapping = computed(() => props.modelValue || { source: 'fixed', value: null, field_id: null })
const isField = computed(() => mapping.value.source === 'field')

const missing = computed(() => isField.value
  && !!mapping.value.field_id
  && !props.fieldOptions.some(field => field.id === mapping.value.field_id))

function update (next) {
  emit('update:modelValue', { source: 'fixed', value: null, field_id: null, ...next })
}

function setSource (source) {
  if (mapping.value.source === source) return
  update({ source })
}
</script>

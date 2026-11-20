<template>
  <TextInput
    v-bind="$attrs"
    :id="fieldId"
    :name="name"
    :label="label"
    :model-value="modelValue"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-for="(_, slotName) in $slots" #[slotName]="slotProps">
      <slot :name="slotName" v-bind="slotProps || {}" />
    </template>
  </TextInput>
</template>

<script setup>
import TextInput from '~/components/forms/core/TextInput.vue'

defineOptions({ inheritAttrs: false })
const props = defineProps({
  id: { type: String, default: null },
  name: { type: String, required: true },
  label: { type: String, required: true },
  modelValue: { type: [String, Number], default: '' },
})
const emit = defineEmits(['update:modelValue'])
const instanceId = useId()
const fieldId = computed(() => props.id || `field-${instanceId}`)
</script>

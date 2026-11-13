<template>
  <fieldset class="min-w-0" :disabled="disabled">
    <legend class="text-sm font-semibold text-ink-950">{{ legend }}</legend>
    <p class="mt-1 text-sm leading-relaxed text-ink-600">{{ description }}</p>
    <p v-if="!grants.length" class="mt-3 text-sm text-ink-500">{{ t('mcp.no_available_grants') }}</p>
    <div v-else class="mt-3 divide-y divide-ink-100 rounded-xl border border-ink-200">
      <details v-for="group in groups" :key="group.category" class="px-4 py-1">
        <summary class="min-h-11 cursor-pointer py-3 text-sm font-medium text-ink-900 focus-visible:outline-2 focus-visible:outline-brand-600">
          {{ t(`mcp.categories.${group.category}`) }}
          <span class="ms-1 text-ink-500">({{ group.grants.filter(grant => modelValue.includes(grant.value)).length }}/{{ group.grants.length }})</span>
        </summary>
        <p v-if="group.category !== 'domain' && group.category !== 'selected'" class="mb-2 text-sm leading-relaxed text-amber-900">
          {{ t(`mcp.warnings.${group.category}`) }}
        </p>
        <div v-for="grant in group.grants" :key="grant.value" class="border-t border-ink-100 py-2">
          <CheckboxInput
            :id="`${id}-${grant.value}`"
            :name="`${id}-${grant.value}`"
            :model-value="modelValue.includes(grant.value)"
            :disabled="disabled || (!te(mcpGrantLabelKey(grant.value)) && !modelValue.includes(grant.value))"
            :label="te(mcpGrantLabelKey(grant.value)) ? t(mcpGrantLabelKey(grant.value)) : t('mcp.unknown_grant')"
            wrapper-class="my-0"
            :ui="{ slots: { container: 'min-h-11' } }"
            @update:model-value="value => selectGrant(grant, value === true)"
          />
          <p class="mb-1 ms-7 break-all font-mono text-xs text-ink-500"><bdi dir="ltr">{{ grant.value }}</bdi></p>
        </div>
      </details>
    </div>
  </fieldset>
</template>

<script setup>
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { mcpGrantLabelKey, toggleMcpValue } from '~/lib/mcp/authority.js'

const props = defineProps({
  modelValue: { type: Array, required: true },
  grants: { type: Array, required: true },
  legend: { type: String, required: true },
  description: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const { t, te } = useI18n()
const id = useId()
const groups = computed(() => [...new Set(props.grants.map(grant => grant.category || 'selected'))].map(category => ({
  category,
  grants: props.grants.filter(grant => (grant.category || 'selected') === category),
})))
function selectGrant(grant, selected) {
  if (props.disabled || (selected && !te(mcpGrantLabelKey(grant.value)))) return
  emit('update:modelValue', toggleMcpValue(props.modelValue, grant.value, selected))
}
</script>

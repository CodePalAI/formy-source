<template>
  <div
    class="flex min-w-0 flex-1 items-center gap-2"
    :class="{ 'flex-wrap': config.compact }"
  >
    <!-- AND/OR Logic with consistent width -->
    <!-- First rule: "Where" text -->
    <!-- Second rule: operator selector -->
    <!-- Third+ rules: text-only operator -->
    
    <div
      v-if="index === 0"
      class="w-17 flex-shrink-0 text-end text-sm font-medium text-ink-600"
    >
      {{ whereText }}
    </div>

    <div
      v-else-if="index === 1"
      class="w-17 flex-shrink-0 text-end"
    >
      <USelectMenu
        v-model="currentOperator"
        :items="operatorOptions"
        value-key="value"
        class="w-full"
        size="sm"
        variant="outline"
        :search-input="false"
        :aria-label="t('form_logic.builder.join_operator')"
      />
    </div>

    <div
      v-else
      class="w-17 flex-shrink-0 text-end text-sm font-medium text-ink-600"
    >
      {{ operatorDisplayName }}
    </div>

    <!-- Field Selector -->
    <USelectMenu
      v-model="selectedField"
      :items="availableFields"
      value-key="value"
      :placeholder="t('form_logic.builder.select_field')"
      :aria-label="t('form_logic.builder.select_field')"
      :class="config.compact ? 'min-w-0 flex-1' : 'min-w-[140px] max-w-[200px]'"
      size="sm"
      :icon="selectedFieldIcon"
      :ui="{
        content: 'max-w-[min(25rem,calc(100vw-2rem))]'
      }"
      searchable
    />

    <!-- Rule Component (operator + value) - show when field is selected -->
    <div
      v-if="selectedField"
      class="flex min-w-0 flex-1 items-center"
      :class="{ 'basis-full': config.compact }"
    >
      <slot
        name="rule"
        :rule-component="ruleComponent"
        :rule-data="ruleData"
        :rule-identifier="selectedField"
        :update-rule-data="updateRuleData"
      >
        <component
          v-if="ruleComponent"
          :is="ruleComponent"
          :model-value="ruleData"
          @update:model-value="updateRuleData"
        />
      </slot>
    </div>
  </div>
</template>

<script setup>
const props = defineProps({
  config: {
    type: Object,
    required: true
  },
  query: {
    type: Object,
    required: true
  },
  index: {
    type: Number,
    required: true
  },
  selectedOperator: {
    type: String,
    default: ''
  },
  operatorOptions: {
    type: Array,
    default: () => []
  },
  whereText: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['query-update', 'operator-update'])

const { t } = useI18n()

const ruleDefinition = computed(() => {
  return props.config.rules.find(rule => rule.identifier === props.query.identifier)
})

const ruleComponent = computed(() => {
  return ruleDefinition.value?.component
})

const availableFields = computed(() => {
  const fieldOption = rule => ({
    label: rule.name,
    value: rule.identifier,
    icon: rule.icon,
    iconClass: rule.iconClass
  })
  if (!props.config.rules.some(rule => rule.group)) return props.config.rules.map(fieldOption)

  const groups = new Map()
  for (const rule of props.config.rules) {
    const key = rule.group || ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(fieldOption(rule))
  }
  return [...groups].flatMap(([label, fields]) => [
    ...(label ? [{ type: 'label', label }] : []),
    ...fields,
  ])
})

/**
 * The field a condition points at is the one thing an author scans for, and a
 * long list of same-looking names is slow to read. The type icon the palette
 * already uses everywhere else makes the picked field recognisable at a glance.
 */
const selectedFieldIcon = computed(() => ruleDefinition.value?.icon)

const selectedField = computed({
  get: () => props.query.identifier || '',
  set: (identifier) => {
    const ruleDefinition = props.config.rules.find(r => r.identifier === identifier)
    emit('query-update', {
      ...props.query,
      identifier,
      value: ruleDefinition?.initialValue || null
    })
  }
})

// Auto-set first field if no field is selected
watchEffect(() => {
  if (!props.query.identifier && props.config.rules.length > 0) {
    const firstRule = props.config.rules[0]
    emit('query-update', {
      ...props.query,
      identifier: firstRule.identifier,
      value: firstRule.initialValue || null
    })
  }
})

const ruleData = computed({
  get: () => props.query.value,
  set: (value) => {
    emit('query-update', {
      ...props.query,
      value
    })
  }
})

function updateRuleData(newData) {
  ruleData.value = newData
}

const currentOperator = computed({
  get: () => props.selectedOperator,
  set: (value) => emit('operator-update', value)
})

const operatorDisplayName = computed(() => {
  const operator = props.operatorOptions.find(op => op.value === props.selectedOperator)
  // Falling back to a hardcoded "And" printed untranslated English into the
  // Hebrew builder whenever a saved tree carried an unknown operator id.
  return operator?.label || props.operatorOptions[0]?.label || ''
})
</script>

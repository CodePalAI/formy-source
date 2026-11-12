<template>
  <div>
    <OptionSelectorInput
      :options="availableOptions"
      v-model="selectedOption"
      :multiple="false"
      :disabled="false"
      :clearable="!isLockedHidden"
      :columns="availableOptions.length || 1"
      :label="t('editor.field_state.label')"
      name="field_state"
    />

    <!--
      A generated id has to be hidden — it is filled in by the server and has no
      respondent-facing meaning. Locking the control and saying why beats
      letting the author pick "required", watching it snap back to "hidden",
      and having no idea what moved it.
    -->
    <p
      v-if="isLockedHidden"
      class="mt-1.5 flex items-start gap-1.5 text-xs text-ink-500"
    >
      <UIcon
        name="i-heroicons-lock-closed-20-solid"
        class="mt-0.5 size-3.5 shrink-0 text-ink-400"
      />
      <span>{{ t('editor.field_state.locked_by_generated_id') }}</span>
    </p>
    <p
      v-else
      class="mt-1.5 text-xs leading-relaxed text-ink-500"
    >
      {{ stateHint }}
    </p>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const props = defineProps({
  field: {
    type: Object,
    required: true
  },
  canBeDisabled: {
    type: Boolean,
    default: true
  },
  canBeRequired: {
    type: Boolean,
    default: true
  },
  canBeHidden: {
    type: Boolean,
    default: true
  }
})
const emit = defineEmits(['update:field'])

const options = computed(() => [
  {
    name: 'required',
    label: t('editor.field_state.required'),
    icon: 'lucide:asterisk',
    selectedIcon: 'lucide:asterisk',
    tooltip: t('editor.field_state.required_tooltip'),
    iconClass: (isActive) => isActive ? 'text-red-500' : '',
  },
  {
    name: 'hidden',
    label: t('editor.field_state.hidden'),
    icon: 'heroicons:eye',
    selectedIcon: 'heroicons:eye-slash-solid',
    tooltip: t('editor.field_state.hidden_tooltip'),
  },
  {
    name: 'disabled',
    label: t('editor.field_state.disabled'),
    icon: 'heroicons:lock-open',
    selectedIcon: 'heroicons:lock-closed-solid',
    tooltip: t('editor.field_state.disabled_tooltip'),
  }
])

// A field whose value the server generates is only coherent while hidden, so
// the other two states are shown but not selectable rather than disappearing —
// a control that changes shape is harder to trust than one that explains itself.
const isLockedHidden = computed(() => Boolean(
  props.field.generates_uuid || props.field.generates_auto_increment_id
))

const availableOptions = computed(() => {
  return options.value.filter(option => {
    if (option.name === 'disabled') return props.canBeDisabled
    if (option.name === 'required') return props.canBeRequired
    if (option.name === 'hidden') return props.canBeHidden
    return true
  }).map(option => (
    isLockedHidden.value && option.name !== 'hidden'
      ? { ...option, disabled: true, tooltip: t('editor.field_state.locked_by_generated_id') }
      : option
  ))
})

const selectedOption = computed({
  get() {
    if (isLockedHidden.value) return 'hidden'
    // Only one can be true at a time, priority: required > hidden > disabled
    if (props.field.required) return 'required'
    if (props.field.hidden) return 'hidden'
    if (props.field.disabled) return 'disabled'
    return null
  },
  set(optionName) {
    if (isLockedHidden.value) return
    // Reset all
    props.field.required = false
    props.field.hidden = false
    props.field.disabled = false
    // Apply business logic
    if (optionName === 'required') {
      props.field.required = true
      props.field.hidden = false
    } else if (optionName === 'hidden') {
      props.field.hidden = true
      props.field.required = false
      props.field.disabled = false
      props.field.generates_uuid = false
      props.field.generates_auto_increment_id = false
    } else if (optionName === 'disabled') {
      props.field.disabled = true
      props.field.hidden = false
    }
    emit('update:field', { ...props.field })
  }
})

/** One line describing what the chosen state does to the rendered form. */
const stateHint = computed(() => {
  const selected = selectedOption.value
  if (!selected) return t('editor.field_state.optional_hint')
  return t(`editor.field_state.${selected}_tooltip`)
})
</script>

<template>
  <fieldset class="min-w-0" :data-testid="testid">
    <legend v-if="legend" class="mb-2 text-sm font-medium text-ink-800">{{ legend }}</legend>
    <div class="grid gap-2" :class="compact ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'">
      <label
        v-for="option in options"
        :key="option.value"
        class="emp-channel relative flex cursor-pointer flex-col gap-1 rounded-xl border bg-white p-3 t-fast has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500/60"
        :class="[
          modelValue === option.value ? 'border-brand-500 bg-brand-50/50 shadow-[var(--shadow-xs)]' : 'border-ink-200 hover:border-ink-300',
          option.disabled ? 'cursor-not-allowed opacity-60' : '',
        ]"
        :data-testid="`channel-${option.value}`"
      >
        <input
          type="radio"
          class="sr-only"
          :name="name"
          :value="option.value"
          :checked="modelValue === option.value"
          :disabled="option.disabled"
          :aria-describedby="`${name}-${option.value}-hint`"
          @change="emit('update:modelValue', option.value)"
        >
        <span class="flex items-center gap-2 text-sm font-medium text-ink-900">
          <UIcon :name="option.icon" class="h-4 w-4 shrink-0" :class="modelValue === option.value ? 'text-brand-600' : 'text-ink-500'" aria-hidden="true" />
          {{ option.label }}
          <UIcon
            v-if="modelValue === option.value"
            name="i-heroicons-check-circle-20-solid"
            class="ms-auto h-4 w-4 text-brand-600"
            aria-hidden="true"
          />
        </span>
        <span :id="`${name}-${option.value}-hint`" class="text-xs leading-5 text-ink-500">{{ option.hint }}</span>
      </label>
    </div>
  </fieldset>
</template>

<script setup>
/**
 * How the hire gets their link: SMS, WhatsApp, email or a link HR passes on
 * themselves. Native radios (arrow keys move between them), each card saying
 * what happens; a channel that cannot work here says why instead of failing
 * after the click.
 */
import { computed, useId } from 'vue'

const props = defineProps({
  modelValue: { type: String, default: null },
  channels: { type: Array, default: () => ['sms', 'whatsapp', 'email', 'copy'] },
  messaging: { type: Object, default: () => ({}) },
  phone: { type: Boolean, default: true },
  email: { type: Boolean, default: true },
  legend: { type: String, default: '' },
  compact: { type: Boolean, default: false },
  testid: { type: String, default: 'employees-channel-picker' },
})

const emit = defineEmits(['update:modelValue'])

const { t } = useI18n()
const name = `emp-channel-${useId()}`

const ICONS = {
  sms: 'i-heroicons-device-phone-mobile',
  whatsapp: 'i-heroicons-chat-bubble-oval-left-ellipsis',
  email: 'i-heroicons-envelope',
  copy: 'i-heroicons-link',
}

const options = computed(() => props.channels.map((value) => {
  let disabled = false
  let hint = t(`employees.console.channel_hint.${value}`)
  if (value === 'sms' && props.messaging?.sms === false) {
    disabled = true
    hint = t('employees.console.channel_unavailable.sms')
  } else if ((value === 'sms' || value === 'whatsapp') && !props.phone) {
    disabled = true
    hint = t('employees.console.channel_unavailable.phone')
  } else if (value === 'email' && !props.email) {
    disabled = true
    hint = t('employees.console.channel_unavailable.email')
  }
  return { value, label: t(`employees.console.channel.${value}`), icon: ICONS[value], hint, disabled }
}))
</script>

<style scoped>
.emp-channel:active {
  transform: scale(0.985);
}

@media (prefers-contrast: more) {
  .emp-channel {
    border-color: var(--color-ink-500);
  }
}
</style>

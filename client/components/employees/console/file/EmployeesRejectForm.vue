<template>
  <form
    class="space-y-3 rounded-xl border border-[var(--color-state-danger)]/25 bg-[var(--color-state-danger-surface)]/50 p-3 sm:p-4"
    data-testid="employees-reject-form"
    @submit.prevent="submit"
    @keydown.esc.prevent.stop="$emit('cancel')"
  >
    <UFormField :label="t('employees.file.reject_reason')" required :error="error || undefined">
      <UTextarea
        ref="field"
        v-model="reason"
        :dir="fieldDir(reason)"
        :rows="2"
        autoresize
        class="w-full"
        :maxlength="500"
        :placeholder="t('employees.file.reject_placeholder')"
        data-testid="employees-reject-reason"
      />
    </UFormField>
    <div class="flex flex-wrap gap-1.5" role="group" :aria-label="t('employees.file.quick_reasons')">
      <button
        v-for="quick in QUICK"
        :key="quick"
        type="button"
        class="rounded-full border border-ink-200 bg-white px-2.5 py-1 text-xs text-ink-700 t-fast hover:border-ink-300 hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 active:scale-[0.97]"
        @click="useQuick(quick)"
      >
        {{ t(`employees.file.quick.${quick}`) }}
      </button>
    </div>
    <div class="flex flex-wrap items-end gap-3">
      <UFormField v-if="canSend" :label="t('employees.file.notify_label')" class="min-w-[12rem]">
        <USelect v-model="notify" :items="notifyItems" class="w-full" />
      </UFormField>
      <div class="ms-auto flex gap-2">
        <UButton color="neutral" variant="ghost" :label="t('common.cancel')" :disabled="busy" @click="$emit('cancel')" />
        <UButton type="submit" color="error" :label="t('employees.file.reject_submit')" :loading="busy" data-testid="employees-reject-submit" />
      </div>
    </div>
  </form>
</template>

<script setup>
/**
 * "החזרה לתיקון": why, in words the hire will read (quick reasons fill the
 * common ones), and how to tell them. The hire gets a link to this one item.
 */
import { computed, onMounted, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'

const QUICK = ['unclear', 'missing_page', 'not_valid', 'missing_signature']

const props = defineProps({
  busy: { type: Boolean, default: false },
  canSend: { type: Boolean, default: false },
  messaging: { type: Object, default: () => ({}) },
  hasPhone: { type: Boolean, default: false },
  hasEmail: { type: Boolean, default: false },
})

const emit = defineEmits(['submit', 'cancel'])

const { t } = useI18n()
const field = ref(null)
const reason = ref('')
const error = ref('')

const notifyItems = computed(() => [
  props.hasPhone && props.messaging?.sms !== false && { label: t('employees.console.channel.sms'), value: 'sms' },
  props.hasPhone && { label: t('employees.console.channel.whatsapp'), value: 'whatsapp' },
  props.hasEmail && { label: t('employees.console.channel.email'), value: 'email' },
  { label: t('employees.file.notify_none'), value: 'none' },
].filter(Boolean))

const notify = ref(notifyItems.value[0]?.value ?? 'none')

function useQuick(quick) {
  const text = t(`employees.file.quick.${quick}`)
  reason.value = reason.value.trim() ? `${reason.value.trim()} ${text}` : text
  error.value = ''
  field.value?.textareaRef?.focus?.()
}

function submit() {
  const text = reason.value.trim()
  if (text.length < 3) {
    error.value = t('employees.file.reject_reason_short')
    field.value?.textareaRef?.focus?.()
    return
  }
  error.value = ''
  emit('submit', { reason: text, notify: props.canSend ? notify.value : 'none' })
}

onMounted(() => {
  field.value?.textareaRef?.focus?.()
})
</script>

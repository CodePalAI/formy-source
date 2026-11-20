<template>
  <form
    class="space-y-4"
    data-testid="pause-form"
    @submit.prevent="submitPause"
  >
    <div class="grid gap-4 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
      <UFormField
        :label="label('control.reason')"
        :help="label('control.reason_help')"
        required
      >
        <USelect
          v-model="form.reason_code"
          :placeholder="label('choose')"
          :items="reasonOptions"
          class="w-full"
          data-testid="pause-reason"
        />
      </UFormField>
      <UFormField
        :label="label('control.note')"
        :help="label('control.note_help')"
      >
        <UTextarea
          v-model="form.note"
          :dir="fieldDir(form.note)"
          :rows="2"
          :maxlength="2000"
          autoresize
          class="w-full"
        />
      </UFormField>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-3">
      <SigningProtectedHint />
      <UButton
        :color="secondary ? 'neutral' : 'warning'"
        :variant="secondary ? 'outline' : 'solid'"
        icon="i-heroicons-pause"
        data-testid="pause-button"
        :disabled="!form.reason_code"
        :loading="pending"
        @click="submitPause"
      >
        {{ submitLabel }}
      </UButton>
    </div>
  </form>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import SigningProtectedHint from './SigningProtectedHint.vue'

const props = defineProps({
  pending: { type: Boolean, default: false },
  submit: { type: Function, required: true },
  submitLabel: { type: String, required: true },
  secondary: { type: Boolean, default: false },
})

const PAUSE_REASONS = ['incident', 'suspected_key_compromise', 'plane_fault', 'legal_request', 'maintenance', 'drill', 'other']
const { label, enumLabel } = useSigningServiceFormat()
const form = reactive({ reason_code: null, note: '' })
const reasonOptions = computed(() => PAUSE_REASONS.map(value => ({ label: enumLabel('pause_reason', value), value })))

let submitting = false
function submitPause() {
  if (!form.reason_code || submitting) return
  submitting = true
  const payload = { reason_code: form.reason_code, note: form.note.trim() }
  return Promise.resolve(props.submit(payload)).then((ok) => {
    if (ok) {
      form.reason_code = null
      form.note = ''
    }
  }).finally(() => { submitting = false })
}
</script>

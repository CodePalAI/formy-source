<template>
  <form
    ref="root"
    class="grid max-w-md gap-4"
    novalidate
    :aria-busy="submitting ? 'true' : null"
    @submit.prevent="submit"
  >
    <!-- Read out once, politely; focus moves only when the owner's own
         submit needs their attention. -->
    <p
      class="sr-only"
      role="status"
      aria-live="polite"
    >
      {{ announcement }}
    </p>

    <details class="group text-[0.8125rem] text-ink-700">
      <summary class="flex min-h-11 w-fit cursor-pointer items-center gap-1 font-medium text-ink-700 marker:content-none sm:min-h-9">
        <UIcon
          name="i-heroicons-information-circle"
          class="size-4 text-brand-600"
          aria-hidden="true"
        />
        איפה מוצאים את הפרטים?
      </summary>
      <ol class="mt-1 grid list-decimal gap-1 ps-9 leading-relaxed">
        <li
          v-for="step in WHERE_TO_FIND_STEPS"
          :key="step"
        >
          {{ step }}
        </li>
      </ol>
    </details>

    <p
      v-if="connection"
      class="text-[0.9375rem] text-ink-700"
    >
      מסוף <bdi
        dir="ltr"
        class="font-medium tabular-nums"
      >{{ connection.account_identifier }}</bdi>
    </p>
    <TextInput
      v-else
      :id="`${uid}-terminal`"
      ref="terminalInput"
      :form="form"
      name="terminal_number"
      label="מספר מסוף"
      native-type="text"
      dir="ltr"
      inputmode="numeric"
      autocomplete="off"
      autocapitalize="off"
      :spellcheck="false"
      :disabled="submitting"
      wrapper-class="mb-0"
      :ui="{ slots: { input: 'max-sm:min-h-11 tabular-nums' } }"
      required
      @input-filled="focusField('api_name')"
    />

    <TextInput
      :id="`${uid}-api-name`"
      :form="form"
      name="api_name"
      :label="connection ? 'שם המשתמש החדש (API Name)' : 'שם משתמש API (API Name)'"
      native-type="text"
      dir="ltr"
      autocomplete="off"
      autocapitalize="off"
      :spellcheck="false"
      :max-char-limit="100"
      :disabled="submitting"
      wrapper-class="mb-0"
      :ui="{ slots: { input: 'max-sm:min-h-11' } }"
      required
      @input-filled="submit"
    />

    <fieldset
      v-if="canUseTestTerminal && !connection"
      class="grid gap-1 rounded-lg border border-dashed border-ink-300 px-3 pb-3 text-[0.8125rem] leading-relaxed text-ink-700"
    >
      <legend class="px-1 text-ink-500">
        לצוות Formy בלבד
      </legend>
      <p>
        מסוף <bdi
          dir="ltr"
          class="tabular-nums"
        >{{ CARDCOM_TEST_TERMINAL }}</bdi> הוא מסוף הבדיקות הציבורי של קארדקום: הוא לא גובה כסף, ומפתחים רבים בודקים מולו. את שם המשתמש שלו תמצאו במדריך הצוות.
      </p>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        class="w-fit max-sm:min-h-11"
        :disabled="submitting"
        @click="useTestTerminal"
      >
        מילוי מסוף הבדיקות
      </UButton>
    </fieldset>

    <p class="text-[0.8125rem] leading-relaxed text-ink-600">
      {{ CONNECT_CHECK_NOTE }}
    </p>

    <p
      v-if="failure?.message"
      ref="failureNote"
      tabindex="-1"
      role="alert"
      class="rounded-xl border px-3 py-3 text-[0.8125rem] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:px-4"
      :class="failure.tone === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-red-200 bg-red-50 text-red-700'"
    >
      {{ failure.message }}
    </p>
    <UButton
      v-if="failure?.existingConnectionId"
      color="neutral"
      variant="link"
      icon="i-heroicons-arrow-up"
      class="min-h-11 w-fit px-0 sm:min-h-8"
      @click="emit('show-existing', failure.existingConnectionId)"
    >
      מעבר לחיבור הקיים
    </UButton>

    <div class="flex flex-wrap items-center gap-2">
      <UButton
        type="submit"
        size="lg"
        :loading="submitting"
        class="max-sm:min-h-11 max-sm:w-full max-sm:justify-center"
      >
        {{ submitLabel }}
      </UButton>
      <slot name="actions" />
    </div>
  </form>
</template>

<script setup>
import { computed, nextTick, ref, useId } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import { paymentsApi } from '~/api/payments'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'
import { extractEmailVerificationPayload, showEmailVerificationNotice } from '~/composables/useEmailVerificationRequired'
import {
  CARDCOM_TEST_TERMINAL,
  CONNECT_CHECK_NOTE,
  WHERE_TO_FIND_STEPS,
  describeConnectFailure,
  validateConnectInput,
} from '~/lib/payments/cardcom-connect.js'

/**
 * The two values that connect a Cardcom terminal, checked against Cardcom
 * before anything is stored. With `connection` it replaces that
 * connection's API name instead (Cardcom changes the name whenever a key is
 * rotated), keeping the terminal.
 *
 * The API password is never asked for: payment pages and their results need
 * only the terminal and the API name.
 */
const props = defineProps({
  workspaceId: { type: Number, required: true },
  connection: { type: Object, default: null },
  canUseTestTerminal: { type: Boolean, default: false },
})

const emit = defineEmits(['connected', 'updated', 'show-existing'])

const uid = useId()
const root = ref(null)
const failureNote = ref(null)
const submitting = ref(false)
const failure = ref(null)
const announcement = ref('')

const form = useForm({ terminal_number: '', api_name: '' })

const submitLabel = computed(() => {
  if (submitting.value) return 'בודקים מול קארדקום…'

  return props.connection ? 'עדכון ובדיקה' : 'חיבור קארדקום'
})

function inputFor (name) {
  const id = name === 'terminal_number' ? `${uid}-terminal` : `${uid}-api-name`

  return root.value?.querySelector?.(`[id="${id}"]`) ?? null
}

function focusField (name) {
  nextTick(() => inputFor(name)?.focus?.())
}

function focusFirstInvalid () {
  nextTick(() => root.value?.querySelector?.('[aria-invalid="true"]')?.focus?.())
}

/** Focus the first field: for when the owner asked to connect. */
function focus () {
  focusField(props.connection ? 'api_name' : 'terminal_number')
}

function useTestTerminal () {
  form.terminal_number = CARDCOM_TEST_TERMINAL
  form.errors.clear('terminal_number')
  focusField('api_name')
}

function submit () {
  if (submitting.value) return

  const values = {
    terminal_number: String(form.terminal_number ?? '').trim(),
    api_name: String(form.api_name ?? '').trim(),
  }
  const invalid = validateConnectInput(values, { apiNameOnly: Boolean(props.connection) })
  failure.value = null
  if (Object.keys(invalid).length) {
    form.errors.set(invalid)
    focusFirstInvalid()
    return
  }

  form.errors.clear()
  submitting.value = true
  announcement.value = 'בודקים את הפרטים מול קארדקום…'

  const request = props.connection
    ? paymentsApi.connections.update(props.workspaceId, props.connection.id, { api_name: values.api_name })
    : paymentsApi.connections.create(props.workspaceId, { provider: 'cardcom', ...values })

  return request
    .then((response) => {
      announcement.value = ''
      form.terminal_number = ''
      form.api_name = ''
      emit(props.connection ? 'updated' : 'connected', response?.data ?? null, response?.message ?? null)
    })
    .catch((error) => {
      announcement.value = ''
      if (handlePlanLimitError(error)) return

      // An account that never verified its email cannot connect a terminal
      // (FORMY-SEC-1c). The note below still says why; the notice adds a
      // one-tap resend of the verification email.
      const verification = extractEmailVerificationPayload(error)
      if (verification) {
        showEmailVerificationNotice(verification, { titleKey: 'account_verification.connect_payments.title' })
      }

      const described = describeConnectFailure(error)
      if (described.fieldErrors) {
        form.errors.set(described.fieldErrors)
      }
      failure.value = described.message || described.existingConnectionId ? described : null

      if (described.fieldErrors) focusFirstInvalid()
      else if (described.message) nextTick(() => failureNote.value?.focus?.())
    })
    .finally(() => {
      submitting.value = false
    })
}

defineExpose({ focus })
</script>

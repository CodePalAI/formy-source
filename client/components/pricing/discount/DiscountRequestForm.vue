<template>
  <VForm
    ref="formElement"
    :form="form"
    size="md"
    method="post"
    novalidate
    :aria-busy="busy"
    data-testid="discount-request-form"
    @submit.prevent="submit"
  >
    <fieldset
      :disabled="busy"
      class="min-w-0 space-y-4"
    >
      <fieldset class="min-w-0">
        <legend class="mb-2 text-sm font-semibold text-ink-900">
          {{ t('discount_request.form.type_legend') }}
        </legend>
        <div class="grid gap-2 sm:grid-cols-2">
          <label
            v-for="option in typeOptions"
            :key="option.value"
            :for="`${uid}-type-${option.value}`"
            class="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-500"
            :class="form.type === option.value ? 'border-brand-500 bg-brand-50' : 'border-ink-200 bg-white hover:border-ink-300'"
          >
            <input
              :id="`${uid}-type-${option.value}`"
              v-model="form.type"
              type="radio"
              :name="`${uid}-type`"
              :value="option.value"
              class="mt-1 size-4 shrink-0 accent-brand-600"
              :data-testid="`discount-request-type-${option.value}`"
            >
            <span class="min-w-0">
              <span class="block text-sm font-semibold text-ink-900">{{ option.label }}</span>
              <span class="mt-0.5 block text-xs leading-5 text-ink-600">{{ option.help }}</span>
            </span>
          </label>
        </div>
      </fieldset>

      <AccessibleField
        :id="`${uid}-organization`"
        name="organization_name"
        :label="form.type === 'student' ? t('discount_request.form.institution') : t('discount_request.form.organization')"
        :help="form.type === 'student' ? t('discount_request.form.institution_help') : t('discount_request.form.organization_help')"
        autocomplete="organization"
        :max-char-limit="191"
        :required="true"
        data-testid="discount-request-organization"
      />

      <AccessibleField
        v-if="form.type === 'nonprofit'"
        :id="`${uid}-registration`"
        name="registration_number"
        :label="t('discount_request.form.registration_number')"
        :help="t('discount_request.form.registration_number_help')"
        inputmode="numeric"
        dir="ltr"
        autocomplete="off"
        :spellcheck="false"
        :max-char-limit="16"
        :required="true"
        data-testid="discount-request-registration"
      />

      <div class="min-w-0">
        <label
          :for="`${uid}-proof`"
          class="block text-sm font-semibold text-ink-900"
        >
          {{ form.type === 'student' ? t('discount_request.form.proof_student') : t('discount_request.form.proof_nonprofit') }}
          <span
            class="text-red-700"
            aria-hidden="true"
          >*</span>
        </label>
        <p
          :id="`${uid}-proof-help`"
          class="mt-1 text-xs leading-5 text-ink-600"
        >
          {{ proofHelp }}
        </p>
        <input
          :id="`${uid}-proof`"
          type="file"
          name="proof"
          :accept="PROOF_ACCEPT"
          required
          :aria-invalid="proofError ? 'true' : null"
          :aria-describedby="proofDescribedBy"
          class="mt-2 block w-full min-w-0 rounded-lg border border-ink-200 bg-white text-sm text-ink-700 file:me-3 file:min-h-11 file:cursor-pointer file:border-0 file:bg-brand-50 file:px-4 file:text-sm file:font-semibold file:text-brand-700 hover:file:bg-brand-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          data-testid="discount-request-proof"
          @change="onProofPicked"
        >
        <p
          v-if="proofError"
          :id="`${uid}-proof-error`"
          class="mt-1 text-sm text-red-700"
        >
          {{ proofError }}
        </p>
      </div>

      <TextAreaInput
        :id="`${uid}-note`"
        name="note"
        :label="t('discount_request.form.note')"
        :help="t('discount_request.form.note_help')"
        :max-char-limit="1000"
        :show-char-limit="true"
        :ui="{ slots: { input: 'min-h-20 resize-y' } }"
      />
    </fieldset>

    <p
      v-if="error"
      role="alert"
      class="mt-4 text-sm leading-6 text-red-700"
      data-testid="discount-request-error"
    >
      {{ error }}
    </p>

    <p class="mt-4 text-xs leading-5 text-ink-500">
      {{ t('discount_request.form.privacy_note', { days: retentionDays }) }}
      <NuxtLink
        to="/privacy-policy"
        target="_blank"
        class="underline underline-offset-2 hover:text-ink-700"
      >{{ t('discount_request.form.privacy_link') }}<span class="sr-only"> {{ t('discount_request.opens_new_tab') }}</span></NuxtLink>
    </p>

    <div class="mt-5 flex flex-wrap gap-2">
      <UButton
        type="submit"
        class="min-h-11"
        :loading="busy"
        data-testid="discount-request-submit"
      >
        {{ t('discount_request.form.submit') }}
      </UButton>
      <UButton
        v-if="cancellable"
        type="button"
        color="neutral"
        variant="ghost"
        class="min-h-11"
        :disabled="busy"
        @click="emit('cancel')"
      >
        {{ t('discount_request.form.cancel') }}
      </UButton>
    </div>
  </VForm>
</template>

<script setup>
import { computed, nextTick, ref, useId } from 'vue'
import AccessibleField from '~/components/accessibility/AccessibleField.vue'
import { useDiscountEligibility } from '~/composables/query/useDiscountEligibility'
import { readableServerMessage } from '~/lib/server-message.js'
import { normalizePhoto } from '~/lib/forms/normalize-photo.js'
import {
  DEFAULT_MAX_PROOF_KB,
  PROOF_ACCEPT,
  buildDiscountRequestFormData,
  isValidRegistrationNumber,
  proofFileProblem,
} from '~/lib/billing/discount-eligibility'

/**
 * The request itself: who is asking (a registered nonprofit or a student),
 * the organisation or institution, the nonprofit's registration number, and
 * the proof. The browser checks what it can so a 10MB scan is not uploaded
 * only to be refused; the server checks everything again.
 */
const props = defineProps({
  /** Where the request is made from and the plan on screen, for the approval email's link back. */
  context: { type: Object, default: () => ({}) },
  /** `limits` from the status payload: `{ max_proof_kb }`. */
  limits: { type: Object, default: () => ({}) },
  /** How long the proof is kept after the decision, for the privacy note. */
  retentionDays: { type: Number, default: 30 },
  cancellable: { type: Boolean, default: false },
})

const emit = defineEmits(['submitted', 'cancel'])

const { t } = useI18n()
const uid = useId()
const form = useForm({ type: 'nonprofit', organization_name: '', registration_number: '', note: '' })
const formElement = ref(null)
const proof = ref(null)
const proofError = ref('')
const error = ref('')
const busy = ref(false)
const { submit: submitMutation } = useDiscountEligibility({ enabled: false })

const maxProofKb = computed(() => Number(props.limits?.max_proof_kb) || DEFAULT_MAX_PROOF_KB)
const maxProofMb = computed(() => Math.round(maxProofKb.value / 1024))

const typeOptions = computed(() => [
  { value: 'nonprofit', label: t('discount_request.types.nonprofit'), help: t('discount_request.form.type_nonprofit_help') },
  { value: 'student', label: t('discount_request.types.student'), help: t('discount_request.form.type_student_help') },
])

const proofHelp = computed(() => (form.type === 'student'
  ? t('discount_request.form.proof_student_help', { size: maxProofMb.value })
  : t('discount_request.form.proof_nonprofit_help', { size: maxProofMb.value })))

const proofDescribedBy = computed(() => [
  `${uid}-proof-help`,
  proofError.value ? `${uid}-proof-error` : null,
].filter(Boolean).join(' '))

function proofProblemMessage(problem) {
  if (problem === 'missing') return t('discount_request.form.errors.proof_missing')
  if (problem === 'size') return t('discount_request.form.errors.proof_size', { size: maxProofMb.value })
  if (problem === 'type') return t('discount_request.form.errors.proof_type')
  return ''
}

function onProofPicked(event) {
  const file = event?.target?.files?.[0] || null
  proof.value = file
  proofError.value = file ? proofProblemMessage(proofFileProblem(file, { maxKb: maxProofKb.value })) : ''
}

function focusInvalid() {
  nextTick(() => {
    formElement.value?.$el?.querySelector('[aria-invalid="true"]')?.focus()
  })
}

function validate() {
  const errors = {}
  if (String(form.organization_name || '').trim().length < 2) {
    errors.organization_name = [t('discount_request.form.errors.organization')]
  }
  if (form.type === 'nonprofit' && !isValidRegistrationNumber(form.registration_number)) {
    errors.registration_number = [t('discount_request.form.errors.registration_number')]
  }
  form.errors.set(errors)

  const problem = proofFileProblem(proof.value, { maxKb: maxProofKb.value })
  proofError.value = proofProblemMessage(problem)

  return Object.keys(errors).length === 0 && !problem
}

function applyServerErrors(errors) {
  const { proof: proofErrors, ...fieldErrors } = errors || {}
  form.errors.set(fieldErrors)
  if (Array.isArray(proofErrors) && proofErrors.length) proofError.value = proofErrors[0]
}

function submit() {
  if (busy.value) return
  error.value = ''
  if (!validate()) {
    error.value = t('discount_request.form.errors.check_fields')
    focusInvalid()
    return
  }

  busy.value = true
  const picked = proof.value

  // An iPhone photo is HEIC and many megabytes; the reviewer's browser opens a
  // JPEG. A HEIC this browser cannot decode is sent as it is: the server takes it.
  return normalizePhoto(picked)
    .catch(() => picked)
    .then((file) => submitMutation.mutateAsync(buildDiscountRequestFormData({
      ...form.data(),
      plan_family: props.context?.planFamily,
      plan_interval: props.context?.planInterval,
      source_surface: props.context?.sourceSurface,
    }, file)))
    .then((response) => {
      emit('submitted', response?.eligibility ?? null, response?.message ?? '')
    })
    .catch((failure) => {
      const status = failure?.response?.status ?? failure?.statusCode ?? failure?.status
      const data = failure?.response?._data || failure?.data || {}
      if (status === 422 && data.errors && typeof data.errors === 'object') {
        applyServerErrors(data.errors)
        error.value = t('discount_request.form.errors.check_fields')
        focusInvalid()
        return
      }
      error.value = readableServerMessage(failure) || t('discount_request.form.errors.failed')
    })
    .finally(() => {
      busy.value = false
    })
}
</script>

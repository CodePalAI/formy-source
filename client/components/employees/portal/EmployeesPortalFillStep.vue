<template>
  <article class="step">
    <EmployeesPortalStepHeader
      :item="item"
      :scoped="scoped"
      :locked="locked"
      @back="emit('back')"
    />

    <form
      class="step__body"
      novalidate
      @submit.prevent="submit"
    >
      <EmployeesPortalErrorSummary
        ref="summary"
        :errors="summaryErrors"
      />

      <p
        v-if="!fields.length"
        class="step__empty"
      >
        {{ t('employees.portal.fill.empty') }}
      </p>
      <EmployeesPortalFieldRenderer
        v-else
        v-model="answers"
        :fields="fields"
        :errors="errors"
        :id-prefix="idPrefix"
        :disabled="locked || busy"
      />

      <EmployeesPortalSignOff
        v-if="!locked"
        v-model="signOff"
        :needs="needs"
        :consent-text="item.consent_text"
        :errors="signOffErrors"
        :id-prefix="idPrefix"
        :disabled="busy"
      />

      <p
        v-if="failure"
        class="step__failure"
        role="alert"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-16-solid"
          class="mt-0.5 size-5 shrink-0"
          aria-hidden="true"
        />
        {{ failure }}
      </p>

      <EmployeesPortalActionBar>
        <template v-if="locked">
          <UButton
            block
            size="xl"
            color="neutral"
            variant="outline"
            class="portal-cta"
            :label="t('employees.portal.step.back')"
            @click="emit('back')"
          />
        </template>
        <template v-else>
          <EmployeesPortalSaveStatus :state="saveState" />
          <UButton
            type="submit"
            block
            size="xl"
            color="primary"
            class="portal-cta"
            :loading="busy"
            :label="submitLabel"
          />
        </template>
      </EmployeesPortalActionBar>
    </form>
  </article>
</template>

<script setup>
/**
 * A digital sub-form: the hire's answers, saved as a draft 800ms after they
 * stop typing (and when the page is hidden or left), restored on return, and
 * sent with the declaration or signature the station asks for.
 */
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import EmployeesPortalActionBar from '~/components/employees/portal/EmployeesPortalActionBar.vue'
import EmployeesPortalErrorSummary from '~/components/employees/portal/EmployeesPortalErrorSummary.vue'
import EmployeesPortalFieldRenderer from '~/components/employees/portal/EmployeesPortalFieldRenderer.vue'
import EmployeesPortalSaveStatus from '~/components/employees/portal/EmployeesPortalSaveStatus.vue'
import EmployeesPortalSignOff from '~/components/employees/portal/EmployeesPortalSignOff.vue'
import EmployeesPortalStepHeader from '~/components/employees/portal/EmployeesPortalStepHeader.vue'
import {
  fieldDomId,
  initialAnswers,
  normalizeFields,
  orderedErrorKeys,
  serverErrorKey,
  shapeAnswers,
  signOffBody,
  signOffNeeds,
  validateAnswers,
  validateSignOff,
} from '~/lib/employees/fields'

const props = defineProps({
  item: { type: Object, required: true },
  scoped: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
})

const emit = defineEmits(['back', 'submitted'])
const { t } = useI18n()
const portal = inject('employeePortal')

const DRAFT_DELAY = 800

const idPrefix = `pf-${String(props.item.id).replace(/[^A-Za-z0-9_-]/g, '')}`
const fields = computed(() => normalizeFields(props.item.fields))
const needs = computed(() => signOffNeeds(props.item.signature_mode, props.item.consent_text))

const answers = ref(props.locked
  ? initialAnswers(fields.value, props.item.data, props.item.draft)
  : initialAnswers(fields.value, props.item.draft, props.item.data))
const signOff = ref({ confirmed: false, signature: null })
const errors = ref({})
const signOffErrors = ref({})
const failure = ref(null)
const busy = ref(false)
const summary = ref(null)
const saveState = ref('idle')
const attempted = ref(false)

const submitLabel = computed(() => (props.item.state === 'rejected'
  ? t('employees.portal.submit.fix')
  : t('employees.portal.submit.fill')))

function fieldLabel(key) {
  const [id, row, childId] = key.split('.')
  const field = fields.value.find(entry => entry.id === id)
  if (!field) return ''
  if (row === undefined || !childId) return field.name
  const child = field.fields?.find(entry => entry.id === childId)
  const rowLabel = t('employees.fields.repeater.row', { label: field.item_label || field.name, number: Number(row) + 1 })
  return `${rowLabel}, ${child?.name ?? ''}`
}

function errorMessage(key, code) {
  if (code && typeof code === 'object') return code.message
  const [id, , childId] = key.split('.')
  const field = fields.value.find(entry => entry.id === id)
  const target = childId ? field?.fields?.find(entry => entry.id === childId) : field
  if (target?.type === 'checkbox' && code === 'required') return t('employees.fields.errors.declare')
  return t(`employees.fields.errors.${code}`, { min: field?.min_entries || 1, max: field?.max_entries || 0 })
}

const summaryErrors = computed(() => {
  const list = orderedErrorKeys(fields.value, errors.value).map(key => ({
    id: fieldDomId(idPrefix, key),
    message: `${fieldLabel(key)}: ${errorMessage(key, errors.value[key])}`,
  }))
  if (signOffErrors.value.confirmed) list.push({ id: `${idPrefix}-confirmed`, message: t('employees.fields.errors.confirm') })
  if (signOffErrors.value.signature) list.push({ id: `${idPrefix}-signature`, message: t('employees.fields.errors.signature') })
  return list
})

// After a failed submit, errors follow the answers as they are fixed.
watch(answers, (value) => {
  if (attempted.value) errors.value = validateAnswers(fields.value, value)
}, { deep: true })
watch(signOff, (value) => {
  if (attempted.value) signOffErrors.value = validateSignOff(needs.value, value)
}, { deep: true })

let timer = null
let inflight = null
let queued = false
let lastSaved = JSON.stringify({ answers: answers.value })

function saveDraft() {
  clearTimeout(timer)
  timer = null
  if (props.locked || busy.value) return Promise.resolve()
  if (inflight) {
    queued = true
    return inflight
  }
  const draft = { answers: answers.value }
  const json = JSON.stringify(draft)
  if (json === lastSaved) return Promise.resolve()
  saveState.value = 'saving'
  inflight = portal.saveDraft(props.item.id, draft)
    .then(() => {
      lastSaved = json
      saveState.value = 'saved'
    })
    .catch((error) => {
      if (portal.fatal(error)) return
      saveState.value = 'error'
    })
    .finally(() => {
      inflight = null
      if (queued) {
        queued = false
        saveDraft()
      }
    })
  return inflight
}

watch(answers, () => {
  if (props.locked) return
  clearTimeout(timer)
  timer = setTimeout(saveDraft, DRAFT_DELAY)
}, { deep: true })

function onVisibility() {
  if (document.visibilityState === 'hidden' && timer) saveDraft()
}

onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibility)
  if (timer) saveDraft()
})

function applyServerErrors(serverErrors) {
  const next = {}
  const nextSignOff = {}
  Object.entries(serverErrors ?? {}).forEach(([key, messages]) => {
    const message = portal.readable(Array.isArray(messages) ? messages[0] : messages)
    if (key === 'signature') nextSignOff.signature = 'signature'
    else if (key === 'confirmed') nextSignOff.confirmed = 'confirm'
    else if (key.startsWith('answers.')) next[serverErrorKey(key)] = { message: message || t('employees.fields.errors.invalid') }
  })
  errors.value = next
  signOffErrors.value = nextSignOff
  return Object.keys(next).length + Object.keys(nextSignOff).length > 0
}

function submit() {
  if (busy.value || props.locked) return
  attempted.value = true
  failure.value = null
  errors.value = validateAnswers(fields.value, answers.value)
  signOffErrors.value = validateSignOff(needs.value, signOff.value)
  if (summaryErrors.value.length) {
    summary.value?.focus()
    return
  }
  clearTimeout(timer)
  timer = null
  busy.value = true
  portal.submit(props.item.id, {
    answers: shapeAnswers(fields.value, answers.value),
    ...signOffBody(needs.value, signOff.value),
  })
    .then((result) => {
      lastSaved = JSON.stringify({ answers: answers.value })
      emit('submitted', result)
    })
    .catch((error) => {
      if (portal.fatal(error)) return
      if (portal.status(error) === 422 && applyServerErrors(error?.data?.errors)) {
        summary.value?.focus()
        return
      }
      failure.value = portal.errorText(error)
    })
    .finally(() => {
      busy.value = false
    })
}
</script>

<style scoped>
.step {
  display: flex;
  flex-direction: column;
}

.step__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  margin-block-start: 24px;
}

.step__empty {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-md);
}

.step__failure {
  display: flex;
  gap: 8px;
  margin: 20px 0 0;
  padding: 12px 14px;
  border-radius: var(--radius-lg);
  background: var(--color-state-danger-surface);
  color: var(--color-state-danger);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}
</style>

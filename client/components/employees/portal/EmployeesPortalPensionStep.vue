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
      <p
        v-if="deadline"
        class="deadline"
        :data-tone="deadline.tone"
      >
        <UIcon
          :name="deadline.tone === 'late' ? 'i-heroicons-exclamation-triangle-16-solid' : 'i-heroicons-clock-16-solid'"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        {{ deadline.text }}
      </p>

      <EmployeesPortalErrorSummary
        ref="summary"
        :errors="summaryErrors"
      />

      <fieldset class="group">
        <legend
          :id="modeLegendId"
          class="group__legend"
        >
          {{ t('employees.portal.pension.question') }}
        </legend>
        <EmployeesPortalChoiceCards
          :id="`${idPrefix}-mode`"
          v-model="mode"
          :name="`${idPrefix}-mode`"
          :options="modeOptions"
          :labelledby="modeLegendId"
          :describedby="errors.mode ? `${idPrefix}-mode-error` : null"
          :invalid="Boolean(errors.mode)"
          :disabled="locked || busy"
          required
        />
        <p
          v-if="errors.mode"
          :id="`${idPrefix}-mode-error`"
          class="group__error"
        >
          <UIcon
            name="i-heroicons-exclamation-circle-16-solid"
            class="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          {{ errors.mode }}
        </p>
      </fieldset>

      <Transition name="reveal">
        <div
          v-if="mode === 'existing'"
          key="existing"
          class="reveal"
        >
          <EmployeesPortalCaptureCard
            :item-id="item.id"
            :title="t('employees.portal.pension.existing_title')"
            :hint="t('employees.portal.pension.existing_hint')"
            :files="item.files ?? []"
            :region-id="`${idPrefix}-files`"
            :error="errors.files ?? null"
            :disabled="locked"
            @busy="value => uploading = value"
          />
        </div>
        <fieldset
          v-else-if="mode === 'choose'"
          key="choose"
          class="group reveal"
        >
          <legend
            :id="fundLegendId"
            class="group__legend"
          >
            {{ t('employees.portal.pension.fund_question') }}
          </legend>
          <p class="group__hint">
            {{ t('employees.portal.pension.fund_hint') }}
          </p>
          <EmployeesPortalChoiceCards
            :id="`${idPrefix}-fund`"
            v-model="fund"
            :name="`${idPrefix}-fund`"
            :options="fundOptions"
            :labelledby="fundLegendId"
            :describedby="errors.fund ? `${idPrefix}-fund-error` : null"
            :invalid="Boolean(errors.fund)"
            :disabled="locked || busy"
            required
          />
          <p
            v-if="errors.fund"
            :id="`${idPrefix}-fund-error`"
            class="group__error"
          >
            <UIcon
              name="i-heroicons-exclamation-circle-16-solid"
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            {{ errors.fund }}
          </p>
          <div
            v-if="fund === OTHER"
            class="other"
          >
            <label
              :for="`${idPrefix}-other`"
              class="other__label"
            >
              {{ t('employees.portal.pension.other_label') }}
            </label>
            <UInput
              :id="`${idPrefix}-other`"
              v-model="other"
              :dir="fieldDir(other)"
              size="xl"
              class="w-full"
              maxlength="120"
              autocomplete="off"
              :disabled="locked || busy"
              :aria-invalid="errors.other ? 'true' : null"
              :aria-describedby="errors.other ? `${idPrefix}-other-error` : null"
            />
            <p
              v-if="errors.other"
              :id="`${idPrefix}-other-error`"
              class="group__error"
            >
              <UIcon
                name="i-heroicons-exclamation-circle-16-solid"
                class="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {{ errors.other }}
            </p>
          </div>
        </fieldset>
      </Transition>

      <EmployeesPortalSaveStatus
        v-if="!locked"
        :state="saveState"
        class="mt-3"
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
        <UButton
          v-if="locked"
          block
          size="xl"
          color="neutral"
          variant="outline"
          class="portal-cta"
          :label="t('employees.portal.step.back')"
          @click="emit('back')"
        />
        <UButton
          v-else
          type="submit"
          block
          size="xl"
          color="primary"
          class="portal-cta"
          :loading="busy"
          :disabled="uploading"
          :label="item.state === 'rejected' ? t('employees.portal.submit.fix') : t('employees.portal.submit.pension')"
        />
      </EmployeesPortalActionBar>
    </form>
  </article>
</template>

<script setup>
/**
 * The pension choice: either the hire already has an active fund (they hand
 * in a form from it, through the same capture card as any document), or they
 * pick one from the employer's list or name another. The choice is saved as a
 * draft as they make it, and the legal deadline stays in view.
 */
import { computed, inject, onBeforeUnmount, ref, useId, watch } from 'vue'
import EmployeesPortalActionBar from '~/components/employees/portal/EmployeesPortalActionBar.vue'
import EmployeesPortalCaptureCard from '~/components/employees/portal/EmployeesPortalCaptureCard.vue'
import EmployeesPortalChoiceCards from '~/components/employees/portal/EmployeesPortalChoiceCards.vue'
import EmployeesPortalErrorSummary from '~/components/employees/portal/EmployeesPortalErrorSummary.vue'
import EmployeesPortalSaveStatus from '~/components/employees/portal/EmployeesPortalSaveStatus.vue'
import EmployeesPortalSignOff from '~/components/employees/portal/EmployeesPortalSignOff.vue'
import EmployeesPortalStepHeader from '~/components/employees/portal/EmployeesPortalStepHeader.vue'
import { signOffBody, signOffNeeds, validateSignOff } from '~/lib/employees/fields'
import { daysUntil, formatDate } from '~/lib/employees/format'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  item: { type: Object, required: true },
  scoped: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
})

const emit = defineEmits(['back', 'submitted'])
const { t, locale } = useI18n()
const portal = inject('employeePortal')

const OTHER = '__other__'
const DRAFT_DELAY = 800

const idPrefix = `pp-${String(props.item.id).replace(/[^A-Za-z0-9_-]/g, '')}`
const modeLegendId = useId()
const fundLegendId = useId()
const needs = computed(() => signOffNeeds(props.item.signature_mode, props.item.consent_text))
const funds = computed(() => (props.item.pension?.funds ?? []).filter(name => typeof name === 'string' && name.trim()))

const source = props.locked
  ? (props.item.data ?? props.item.draft ?? {})
  : (props.item.draft ?? props.item.data ?? {})
const savedName = typeof source.fund_name === 'string' ? source.fund_name : ''
const savedListed = funds.value.includes(savedName)

const mode = ref(['existing', 'choose'].includes(source.mode) ? source.mode : null)
const fund = ref(source.fund === OTHER || (savedName && !savedListed) ? OTHER : (savedListed ? savedName : null))
const other = ref(typeof source.other === 'string' ? source.other : (savedListed ? '' : savedName))

const signOff = ref({ confirmed: false, signature: null })
const signOffErrors = ref({})
const errors = ref({})
const failure = ref(null)
const busy = ref(false)
const uploading = ref(false)
const summary = ref(null)
const attempted = ref(false)
const saveState = ref('idle')

const modeOptions = computed(() => [
  { value: 'existing', label: t('employees.portal.pension.existing'), description: t('employees.portal.pension.existing_description') },
  { value: 'choose', label: t('employees.portal.pension.choose'), description: t('employees.portal.pension.choose_description') },
])

const fundOptions = computed(() => [
  ...funds.value.map(name => ({ value: name, label: name })),
  { value: OTHER, label: t('employees.portal.pension.other') },
])

const deadline = computed(() => {
  const due = props.item.pension?.due_date ?? props.item.due_date
  if (!due || props.locked) return null
  const left = props.item.pension?.days_left ?? props.item.days_left ?? daysUntil(due)
  const date = formatDate(due, locale.value)
  if (left === null || left === undefined) return { tone: 'calm', text: t('employees.portal.due.by', { date }) }
  if (left < 0) return { tone: 'late', text: t('employees.portal.due.late_by', { date }) }
  if (left === 0) return { tone: 'soon', text: t('employees.portal.due.today_by', { date }) }
  return {
    tone: left <= 3 ? 'soon' : 'calm',
    text: `${t('employees.portal.due.by', { date })} · ${t('employees.portal.due.left', { count: left }, left)}`,
  }
})

const fundName = computed(() => (fund.value === OTHER ? other.value.trim() : (fund.value ?? '')))

function validate() {
  const next = {}
  if (!mode.value) next.mode = t('employees.portal.pension.errors.mode')
  if (mode.value === 'existing' && !(props.item.files ?? []).length) next.files = t('employees.portal.pension.errors.file')
  if (mode.value === 'choose') {
    if (!fund.value) next.fund = t('employees.portal.pension.errors.fund')
    else if (fund.value === OTHER && fundName.value.length < 2) next.other = t('employees.portal.pension.errors.other')
  }
  return next
}

const summaryErrors = computed(() => {
  const ids = { mode: `${idPrefix}-mode`, files: `${idPrefix}-files`, fund: `${idPrefix}-fund`, other: `${idPrefix}-other` }
  const list = Object.entries(errors.value).map(([key, message]) => ({ id: ids[key], message }))
  if (signOffErrors.value.confirmed) list.push({ id: `${idPrefix}-confirmed`, message: t('employees.fields.errors.confirm') })
  if (signOffErrors.value.signature) list.push({ id: `${idPrefix}-signature`, message: t('employees.fields.errors.signature') })
  return list
})

watch([mode, fund, other, () => props.item.files], () => {
  if (attempted.value) errors.value = validate()
})
watch(signOff, (value) => {
  if (attempted.value) signOffErrors.value = validateSignOff(needs.value, value)
}, { deep: true })

let timer = null
let lastSaved = JSON.stringify({ mode: mode.value, fund: fund.value, other: other.value })

function saveDraft() {
  clearTimeout(timer)
  timer = null
  if (props.locked || busy.value) return
  const draft = {
    mode: mode.value,
    fund: fund.value,
    other: other.value,
    fund_name: mode.value === 'choose' ? fundName.value : null,
  }
  const json = JSON.stringify({ mode: draft.mode, fund: draft.fund, other: draft.other })
  if (json === lastSaved) return
  saveState.value = 'saving'
  portal.saveDraft(props.item.id, draft)
    .then(() => {
      lastSaved = json
      saveState.value = 'saved'
    })
    .catch((error) => {
      if (portal.fatal(error)) return
      saveState.value = 'error'
    })
}

watch([mode, fund, other], () => {
  if (props.locked) return
  clearTimeout(timer)
  timer = setTimeout(saveDraft, DRAFT_DELAY)
})

onBeforeUnmount(() => {
  if (timer) saveDraft()
})

function submit() {
  if (busy.value || props.locked || uploading.value) return
  attempted.value = true
  failure.value = null
  errors.value = validate()
  signOffErrors.value = validateSignOff(needs.value, signOff.value)
  if (summaryErrors.value.length) {
    summary.value?.focus()
    return
  }
  clearTimeout(timer)
  timer = null
  busy.value = true
  const body = mode.value === 'existing'
    ? { mode: 'existing' }
    : { mode: 'choose', fund_name: fundName.value }
  portal.submit(props.item.id, { ...body, ...signOffBody(needs.value, signOff.value) })
    .then(result => emit('submitted', result))
    .catch((error) => {
      if (portal.fatal(error)) return
      const serverErrors = error?.data?.errors ?? {}
      if (portal.status(error) === 422 && Object.keys(serverErrors).length) {
        const first = key => portal.readable(Array.isArray(serverErrors[key]) ? serverErrors[key][0] : serverErrors[key])
        const next = {}
        if (serverErrors.mode) next.mode = first('mode') || t('employees.portal.pension.errors.mode')
        if (serverErrors.fund_name) next[fund.value === OTHER ? 'other' : 'fund'] = first('fund_name') || t('employees.portal.pension.errors.fund')
        if (serverErrors.files || serverErrors.file) next.files = t('employees.portal.pension.errors.file')
        errors.value = next
        signOffErrors.value = {
          ...(serverErrors.signature ? { signature: 'signature' } : {}),
          ...(serverErrors.confirmed ? { confirmed: 'confirm' } : {}),
        }
        if (summaryErrors.value.length) {
          summary.value?.focus()
          return
        }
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
  margin-block-start: 20px;
}

.deadline {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 6px;
  margin: 0 0 16px;
  padding: 6px 12px;
  border-radius: var(--radius-full);
  background: var(--color-surface-sunken);
  color: var(--color-ink-700);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
  font-variant-numeric: tabular-nums;
}

.deadline[data-tone='soon'] {
  background: var(--color-state-review-surface);
  color: var(--color-state-review-ink);
}

.deadline[data-tone='late'] {
  background: var(--color-state-danger-surface);
  color: var(--color-state-danger);
}

.group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-inline-size: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.group + .group,
.reveal {
  margin-block-start: 22px;
}

.group__legend {
  margin-block-end: 10px;
  padding: 0;
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
}

.group__hint {
  margin: -4px 0 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
}

.group__error {
  display: flex;
  gap: 6px;
  margin: 0;
  color: var(--color-state-danger);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}

.other {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-block-start: 4px;
}

.other__label {
  color: var(--color-ink-800);
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
}

.reveal-enter-active {
  transition: opacity 220ms var(--ease-out), transform 260ms var(--ease-out);
}

.reveal-leave-active {
  display: none;
}

.reveal-enter-from {
  opacity: 0;
  transform: translateY(6px);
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

@media (forced-colors: active) {
  .deadline {
    border: 1px solid CanvasText;
  }
}
</style>

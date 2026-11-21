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

      <label
        v-if="canCombine && !locked"
        class="combine"
      >
        <input
          v-model="combined"
          type="checkbox"
          class="combine__input"
          :disabled="busy"
        >
        <span class="combine__box" aria-hidden="true">
          <UIcon
            v-if="combined"
            name="i-heroicons-check-16-solid"
            class="size-4"
          />
        </span>
        <span class="combine__text">
          <span class="combine__label">{{ t('employees.portal.upload.combined') }}</span>
          <span class="combine__hint">{{ t('employees.portal.upload.combined_hint') }}</span>
        </span>
      </label>
      <EmployeesPortalSaveStatus
        v-if="canCombine && !locked"
        :state="saveState"
        class="mt-1"
      />

      <div class="cards">
        <EmployeesPortalCaptureCard
          v-for="(part, index) in visibleParts"
          :key="part?.key ?? 'all'"
          :item-id="item.id"
          :part="part"
          :title="cardTitle(part)"
          :hint="cardHint(part)"
          :files="filesFor(part, index)"
          :region-id="cardId(part)"
          :error="partErrors[cardId(part)] ?? null"
          :disabled="locked"
          :single="Boolean(part)"
          @busy="value => setUploading(cardId(part), value)"
        />
      </div>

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
        <template v-else>
          <p
            v-if="uploading"
            class="bar-note"
            aria-hidden="true"
          >
            {{ t('employees.portal.upload.wait') }}
          </p>
          <UButton
            type="submit"
            block
            size="xl"
            color="primary"
            class="portal-cta"
            :loading="busy"
            :disabled="uploading"
            :label="item.state === 'rejected' ? t('employees.portal.submit.fix') : t('employees.portal.submit.upload')"
          />
        </template>
      </EmployeesPortalActionBar>
    </form>
  </article>
</template>

<script setup>
/**
 * A document to hand in by camera or file: one capture card per part (the ID
 * card's front and appendix) or one card for the whole. Files are saved as
 * they upload, so leaving and coming back keeps them; "שליחה" hands the item
 * in. Stations that need consent (the police certificate) carry it here.
 */
import { computed, inject, ref, watch } from 'vue'
import EmployeesPortalActionBar from '~/components/employees/portal/EmployeesPortalActionBar.vue'
import EmployeesPortalCaptureCard from '~/components/employees/portal/EmployeesPortalCaptureCard.vue'
import EmployeesPortalErrorSummary from '~/components/employees/portal/EmployeesPortalErrorSummary.vue'
import EmployeesPortalSaveStatus from '~/components/employees/portal/EmployeesPortalSaveStatus.vue'
import EmployeesPortalSignOff from '~/components/employees/portal/EmployeesPortalSignOff.vue'
import EmployeesPortalStepHeader from '~/components/employees/portal/EmployeesPortalStepHeader.vue'
import { signOffBody, signOffNeeds, validateSignOff } from '~/lib/employees/fields'

const props = defineProps({
  item: { type: Object, required: true },
  scoped: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
})

const emit = defineEmits(['back', 'submitted'])
const { t } = useI18n()
const portal = inject('employeePortal')

const idPrefix = `pu-${String(props.item.id).replace(/[^A-Za-z0-9_-]/g, '')}`
const needs = computed(() => signOffNeeds(props.item.signature_mode, props.item.consent_text))
const parts = computed(() => (props.item.parts?.length ? props.item.parts : [null]))
const canCombine = computed(() => props.item.station?.key === 'id_card' && (props.item.parts?.length ?? 0) > 1)
const combined = ref(Boolean(props.item.draft?.combined ?? props.item.data?.combined ?? false))
const visibleParts = computed(() => (canCombine.value && combined.value ? [parts.value[0]] : parts.value))
const files = computed(() => props.item.files ?? [])

const signOff = ref({ confirmed: false, signature: null })
const signOffErrors = ref({})
const partErrors = ref({})
const failure = ref(null)
const busy = ref(false)
const summary = ref(null)
const attempted = ref(false)
const saveState = ref('idle')
const uploadingCards = ref({})

const uploading = computed(() => Object.values(uploadingCards.value).some(Boolean))

function cardId(part) {
  return `${idPrefix}-part-${part?.key ?? 'all'}`
}

function cardTitle(part) {
  if (!part) return t('employees.portal.upload.generic_title')
  if (canCombine.value && combined.value) return t('employees.portal.upload.combined_title')
  return part.label
}

function cardHint(part) {
  if (part && canCombine.value && combined.value) return t('employees.portal.upload.combined_card_hint')
  return null
}

const partKeys = computed(() => (props.item.parts ?? []).map(part => part.key))

// Files with no part (or a part this type no longer has) show on the first card.
function filesFor(part, index) {
  if (!part) return files.value
  return files.value.filter(file => file.part_key === part.key
    || (index === 0 && !partKeys.value.includes(file.part_key)))
}

function setUploading(id, value) {
  uploadingCards.value = { ...uploadingCards.value, [id]: value }
}

function validateFiles() {
  const next = {}
  if (!files.value.length) {
    next[cardId(visibleParts.value[0])] = t('employees.portal.upload.errors.no_file')
    return next
  }
  if (!props.item.parts?.length) return next
  // Pages filed from a one-file bundle carry their own parts: the server judges those.
  if (files.value.some(file => file.item_id === null)) return next
  visibleParts.value.forEach((part, index) => {
    if (!filesFor(part, index).length) {
      next[cardId(part)] = t('employees.portal.upload.errors.missing_part', { label: part.label })
    }
  })
  return next
}

const summaryErrors = computed(() => {
  const list = visibleParts.value
    .map(part => cardId(part))
    .filter(id => partErrors.value[id])
    .map(id => ({ id, message: partErrors.value[id] }))
  if (signOffErrors.value.confirmed) list.push({ id: `${idPrefix}-confirmed`, message: t('employees.fields.errors.confirm') })
  if (signOffErrors.value.signature) list.push({ id: `${idPrefix}-signature`, message: t('employees.fields.errors.signature') })
  return list
})

watch([files, combined], () => {
  if (attempted.value) partErrors.value = validateFiles()
})
watch(signOff, (value) => {
  if (attempted.value) signOffErrors.value = validateSignOff(needs.value, value)
}, { deep: true })

watch(combined, (value) => {
  saveState.value = 'saving'
  portal.saveDraft(props.item.id, { combined: value })
    .then(() => {
      saveState.value = 'saved'
    })
    .catch((error) => {
      if (portal.fatal(error)) return
      saveState.value = 'error'
    })
})

function submit() {
  if (busy.value || props.locked || uploading.value) return
  attempted.value = true
  failure.value = null
  partErrors.value = validateFiles()
  signOffErrors.value = validateSignOff(needs.value, signOff.value)
  if (summaryErrors.value.length) {
    summary.value?.focus()
    return
  }
  busy.value = true
  portal.submit(props.item.id, {
    ...(canCombine.value && combined.value ? { combined: true } : {}),
    ...signOffBody(needs.value, signOff.value),
  })
    .then(result => emit('submitted', result))
    .catch((error) => {
      if (portal.fatal(error)) return
      const serverErrors = error?.data?.errors ?? {}
      if (portal.status(error) === 422 && (serverErrors.signature || serverErrors.confirmed)) {
        signOffErrors.value = {
          ...(serverErrors.signature ? { signature: 'signature' } : {}),
          ...(serverErrors.confirmed ? { confirmed: 'confirm' } : {}),
        }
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
  margin-block-start: 20px;
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 14px;
  margin-block-start: 16px;
}

.combine {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-block-size: 56px;
  padding: 14px 16px;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: border-color var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out);
}

.combine:active {
  background: var(--color-surface-sunken);
}

.combine:has(.combine__input:checked) {
  border-color: var(--color-brand-500);
  background: var(--color-brand-50);
}

.combine:has(.combine__input:focus-visible) {
  outline: 2px solid var(--color-brand-500);
  outline-offset: 2px;
}

.combine__input {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  opacity: 0;
}

.combine__box {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: 24px;
  block-size: 24px;
  margin-block-start: 1px;
  border: 2px solid var(--color-ink-400);
  border-radius: 6px;
  background: var(--color-surface);
  color: transparent;
}

.combine__input:checked + .combine__box {
  border-color: var(--color-brand-600);
  background: var(--color-brand-600);
  color: #fff;
}

.combine__text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.combine__label {
  color: var(--color-ink-900);
  font-size: var(--text-md);
  font-weight: var(--weight-medium);
}

.combine__hint {
  color: var(--color-ink-600);
  font-size: var(--text-sm);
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

.bar-note {
  margin: 0 0 8px;
  color: var(--color-ink-600);
  font-size: var(--text-sm);
  text-align: center;
}

@media (forced-colors: active) {
  .combine__input:checked + .combine__box {
    background: Highlight;
    color: HighlightText;
  }
}
</style>

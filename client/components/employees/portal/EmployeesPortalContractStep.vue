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

      <section
        class="contract"
        :aria-labelledby="docTitleId"
        :aria-busy="state === 'loading' ? 'true' : null"
      >
        <h2
          :id="docTitleId"
          class="contract__title"
        >
          {{ contract?.name || t('employees.kind.contract') }}
        </h2>

        <div
          v-if="state === 'loading'"
          class="contract__skeleton"
          aria-hidden="true"
        />
        <p
          v-if="state === 'loading'"
          class="sr-only"
          role="status"
        >
          {{ t('employees.portal.contract.loading') }}
        </p>

        <div
          v-else-if="state === 'error'"
          class="contract__failed"
        >
          <p>{{ loadError }}</p>
          <UButton
            size="lg"
            color="neutral"
            variant="outline"
            class="min-h-12"
            :label="t('employees.portal.notice.retry')"
            @click="load()"
          />
        </div>

        <template v-else-if="pages.length">
          <p class="contract__hint">
            {{ t('employees.portal.contract.hint') }}
          </p>
          <ol class="contract__pages">
            <li
              v-for="(page, index) in pages"
              :key="page.number"
            >
              <EmployeesPortalContractPage
                :page="page"
                :spots="spotsFor(page.number)"
                :total="pages.length"
                :eager="index === 0"
                zoomable
                @open="openZoom(index)"
                @broken="onBrokenImage"
              />
            </li>
          </ol>
        </template>

        <div
          v-else-if="contract?.text"
          class="contract__text"
          dir="auto"
        >
          {{ contract.text }}
        </div>

        <p
          v-else
          class="contract__hint"
        >
          {{ t('employees.portal.contract.no_document') }}
        </p>

        <div
          v-if="values.length"
          class="contract__values"
        >
          <h3 class="contract__values-title">
            {{ t('employees.portal.contract.values_title') }}
          </h3>
          <dl class="contract__list">
            <div
              v-for="value in values"
              :key="value.key"
              class="contract__row"
            >
              <dt>{{ value.label }}</dt>
              <dd><bdi>{{ value.value }}</bdi></dd>
            </div>
          </dl>
        </div>
      </section>

      <EmployeesPortalSignOff
        v-if="!locked && state === 'ready'"
        v-model="signOff"
        :needs="needs"
        :consent-text="confirmText"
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
          :disabled="state !== 'ready'"
          :label="item.state === 'rejected' ? t('employees.portal.submit.fix') : t('employees.portal.submit.contract')"
        />
      </EmployeesPortalActionBar>
    </form>

    <UModal
      v-model:open="zoomOpen"
      fullscreen
      :title="zoomTitle"
      :close="{ 'aria-label': t('employees.portal.contract.close_zoom') }"
      :ui="{ body: 'p-0 sm:p-0 bg-ink-100' }"
    >
      <template #actions>
        <div class="zoom-tools">
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            icon="i-heroicons-minus-20-solid"
            :disabled="zoomLevel <= 0"
            :aria-label="t('employees.portal.contract.zoom_out')"
            @click="zoomLevel--"
          />
          <span
            class="zoom-tools__value"
            aria-live="polite"
          >{{ ZOOMS[zoomLevel] * 100 }}%</span>
          <UButton
            color="neutral"
            variant="ghost"
            size="lg"
            icon="i-heroicons-plus-20-solid"
            :disabled="zoomLevel >= ZOOMS.length - 1"
            :aria-label="t('employees.portal.contract.zoom_in')"
            @click="zoomLevel++"
          />
        </div>
      </template>
      <template #body>
        <div class="zoom-stage">
          <div
            class="zoom-stage__page"
            :style="{ inlineSize: `${ZOOMS[zoomLevel] * 100}%` }"
          >
            <EmployeesPortalContractPage
              v-if="zoomPage"
              :page="zoomPage"
              :spots="spotsFor(zoomPage.number)"
              :total="pages.length"
              eager
            />
          </div>
          <div
            v-if="pages.length > 1"
            class="zoom-stage__nav"
          >
            <UButton
              color="neutral"
              variant="outline"
              size="lg"
              class="min-h-12"
              :disabled="zoomIndex <= 0"
              :label="t('employees.portal.contract.previous_page')"
              @click="zoomIndex--"
            />
            <UButton
              color="neutral"
              variant="outline"
              size="lg"
              class="min-h-12"
              :disabled="zoomIndex >= pages.length - 1"
              :label="t('employees.portal.contract.next_page')"
              @click="zoomIndex++"
            />
          </div>
        </div>
      </template>
    </UModal>
  </article>
</template>

<script setup>
/**
 * The contract as the real document: its pages with the hire's own values
 * already in the blanks, a tap to open a page full screen and zoom, the
 * values again as text below (the page images are small on a phone, and a
 * screen reader cannot read them), then the confirmation and, when the
 * contract type asks for it, the signature.
 */
import { computed, inject, onMounted, ref, useId, watch } from 'vue'
import EmployeesPortalActionBar from '~/components/employees/portal/EmployeesPortalActionBar.vue'
import EmployeesPortalContractPage from '~/components/employees/portal/EmployeesPortalContractPage.vue'
import EmployeesPortalErrorSummary from '~/components/employees/portal/EmployeesPortalErrorSummary.vue'
import EmployeesPortalSignOff from '~/components/employees/portal/EmployeesPortalSignOff.vue'
import EmployeesPortalStepHeader from '~/components/employees/portal/EmployeesPortalStepHeader.vue'
import { signOffBody, validateSignOff } from '~/lib/employees/fields'

const props = defineProps({
  item: { type: Object, required: true },
  scoped: { type: Boolean, default: false },
  locked: { type: Boolean, default: false },
})

const emit = defineEmits(['back', 'submitted'])
const { t } = useI18n()
const portal = inject('employeePortal')

const ZOOMS = [1, 1.5, 2, 3]

const docTitleId = useId()
const idPrefix = `pc-${String(props.item.id).replace(/[^A-Za-z0-9_-]/g, '')}`
const contract = ref(null)
const state = ref('loading')
const loadError = ref(null)
const signOff = ref({ confirmed: false, signature: null })
const signOffErrors = ref({})
const failure = ref(null)
const busy = ref(false)
const summary = ref(null)
const attempted = ref(false)
const zoomOpen = ref(false)
const zoomIndex = ref(0)
const zoomLevel = ref(0)
let reloadedForImages = false

const pages = computed(() => (contract.value?.pages ?? []).slice().sort((a, b) => a.number - b.number))
const mode = computed(() => contract.value?.signature_mode ?? props.item.signature_mode)
const confirmText = computed(() => contract.value?.confirm_text || props.item.consent_text || null)
// The contract is always confirmed; a drawn signature only when its type asks.
const needs = computed(() => ({ confirm: true, signature: mode.value === 'draw' }))

const values = computed(() => {
  const seen = new Set()
  return (contract.value?.fields ?? [])
    .filter(field => field.value !== null && field.value !== undefined && String(field.value).trim() !== '')
    .filter((field) => {
      if (seen.has(field.key)) return false
      seen.add(field.key)
      return true
    })
    .map(field => ({ key: field.key, label: field.label || field.key, value: String(field.value) }))
})

const zoomPage = computed(() => pages.value[zoomIndex.value] ?? null)
const zoomTitle = computed(() => t('employees.portal.contract.page_alt', { number: zoomPage.value?.number ?? 1, total: pages.value.length }))

const summaryErrors = computed(() => {
  const list = []
  if (signOffErrors.value.confirmed) list.push({ id: `${idPrefix}-confirmed`, message: t('employees.fields.errors.confirm') })
  if (signOffErrors.value.signature) list.push({ id: `${idPrefix}-signature`, message: t('employees.fields.errors.signature') })
  return list
})

function spotsFor(number) {
  return (contract.value?.fields ?? []).filter(field => Number(field.page) === Number(number)
    && field.value !== null && field.value !== undefined && String(field.value).trim() !== '')
}

function load() {
  state.value = 'loading'
  loadError.value = null
  return portal.contract()
    .then((data) => {
      contract.value = data
      state.value = 'ready'
    })
    .catch((error) => {
      // A live link whose case has no contract document: read the terms, confirm.
      if (portal.status(error) === 404 && error?.data?.message && error.data.message !== 'not_found') {
        contract.value = { pages: [], fields: [], text: null }
        state.value = 'ready'
        return
      }
      if (portal.fatal(error)) return
      loadError.value = portal.errorText(error, 'employees.portal.contract.load_failed')
      state.value = 'error'
    })
}

// Page images are signed URLs; one that has expired while the hire read is
// fetched again once, with fresh URLs.
function onBrokenImage() {
  if (reloadedForImages) return
  reloadedForImages = true
  portal.contract()
    .then((data) => {
      contract.value = data
    })
    .catch(() => {})
}

function openZoom(index) {
  zoomIndex.value = index
  zoomLevel.value = 0
  zoomOpen.value = true
}

function submit() {
  if (busy.value || props.locked || state.value !== 'ready') return
  attempted.value = true
  failure.value = null
  signOffErrors.value = validateSignOff(needs.value, signOff.value)
  if (summaryErrors.value.length) {
    summary.value?.focus()
    return
  }
  busy.value = true
  portal.submit(props.item.id, { confirmed: true, ...signOffBody(needs.value, signOff.value) })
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

watch(signOff, (value) => {
  if (attempted.value) signOffErrors.value = validateSignOff(needs.value, value)
}, { deep: true })

onMounted(load)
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

.contract {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.contract__title {
  margin: 0;
  color: var(--color-ink-900);
  font-size: var(--text-lg);
  font-weight: var(--weight-semibold);
}

.contract__hint {
  margin: 0;
  color: var(--color-ink-600);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
}

.contract__skeleton {
  inline-size: 100%;
  aspect-ratio: 210 / 297;
  border-radius: var(--radius-md);
  background: var(--color-ink-100);
}

.contract__failed {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 16px;
  border-radius: var(--radius-lg);
  background: var(--color-surface-sunken);
  color: var(--color-ink-700);
  font-size: var(--text-base);
}

.contract__pages {
  display: flex;
  flex-direction: column;
  gap: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.contract__text {
  max-block-size: 60vh;
  overflow: auto;
  padding: 16px;
  border: 1px solid var(--color-edge);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  color: var(--color-ink-800);
  font-size: var(--text-md);
  line-height: var(--leading-relaxed);
  white-space: pre-line;
}

.contract__values {
  padding: 14px 16px;
  border-radius: var(--radius-lg);
  background: var(--color-brand-50);
}

.contract__values-title {
  margin: 0 0 8px;
  color: var(--color-ink-900);
  font-size: var(--text-base);
  font-weight: var(--weight-semibold);
}

.contract__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
}

.contract__row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 12px;
  font-size: var(--text-base);
}

.contract__row dt {
  color: var(--color-ink-600);
}

.contract__row dd {
  margin: 0;
  color: var(--color-ink-900);
  font-weight: var(--weight-semibold);
  font-variant-numeric: tabular-nums;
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

.zoom-tools {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-inline-start: auto;
}

.zoom-tools__value {
  min-inline-size: 3.5em;
  color: var(--color-ink-700);
  font-size: var(--text-base);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.zoom-stage {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-block-size: 100%;
  padding: 12px;
  overflow: auto;
}

.zoom-stage__page {
  flex: none;
  max-inline-size: none;
}

.zoom-stage__nav {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
</style>

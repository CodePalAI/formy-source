<template>
  <section
    class="mt-3 overflow-hidden rounded-xl border border-ink-200 bg-white"
    :aria-labelledby="headingId"
    data-testid="auto-number-options"
  >
    <div class="flex items-start gap-2.5 px-3 py-3">
      <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ink-50 text-ink-600">
        <Icon
          name="i-heroicons-hashtag-20-solid"
          class="h-4 w-4"
        />
      </span>
      <div class="min-w-0 flex-1">
        <h3
          :id="headingId"
          class="text-xs font-medium text-ink-500"
        >
          {{ t('editor.field_options.auto_number.title') }}
        </h3>
        <p
          v-if="canUseGeneratedIds"
          :id="`${idPrefix}-outcome`"
          class="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-sm leading-6 text-ink-700 outline-none"
          :aria-busy="isChecking ? 'true' : 'false'"
          tabindex="-1"
          data-testid="auto-number-preview"
        >
          <span>{{ previewLabel }}</span>
          <USkeleton
            v-if="isLoading"
            class="h-5 w-24"
          />
          <bdi
            v-else
            dir="ltr"
            class="break-all text-base font-semibold tabular-nums"
            :class="previewTaken ? 'text-amber-800 line-through decoration-amber-700/70' : ['text-ink-900', { 'opacity-60': isChecking }]"
            data-testid="auto-number-preview-value"
          >{{ previewValue }}</bdi>
        </p>
        <p
          v-if="canUseGeneratedIds && isLive && isDirty"
          class="mt-0.5 flex items-center gap-1 text-xs leading-5"
          :class="checkVerified ? 'text-green-800' : 'text-ink-500'"
          role="status"
          data-testid="auto-number-check-status"
        >
          <Icon
            v-if="checkVerified"
            name="i-heroicons-check-circle-20-solid"
            class="h-3.5 w-3.5 shrink-0"
          />
          <span v-if="checkVerified">{{ t('editor.field_options.auto_number.available') }}</span>
          <span
            v-else-if="isChecking"
            aria-hidden="true"
          >{{ t('editor.field_options.auto_number.checking') }}</span>
        </p>
      </div>
    </div>

    <div class="space-y-3 border-t border-ink-100 px-3 py-3">
      <div
        v-if="!canUseGeneratedIds"
        class="space-y-2"
        data-testid="auto-number-locked"
      >
        <p class="text-xs leading-5 text-ink-600">
          {{ t('editor.field_options.auto_number.plan_locked') }}
        </p>
        <ProTag
          feature="generated_ids"
          scenario="generated_ids"
          :allowed="false"
          :workspace="planWorkspace"
        />
      </div>

      <template v-else>
        <p
          v-if="sharedWith.length"
          class="flex items-start gap-2 rounded-lg bg-ink-50 px-3 py-2 text-xs leading-5 text-ink-700"
          data-testid="auto-number-shared"
        >
          <Icon
            name="i-heroicons-link-20-solid"
            class="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-500"
          />
          <span>{{ t('editor.field_options.auto_number.shared', { names: sharedNames }, sharedWith.length) }}</span>
        </p>

        <div
          v-if="loadError"
          class="space-y-2"
          data-testid="auto-number-load-error"
        >
          <p class="text-xs leading-5 text-red-700">
            {{ t('editor.field_options.auto_number.load_error') }}
          </p>
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-heroicons-arrow-path-20-solid"
            class="press-feedback min-h-11 sm:min-h-0"
            :label="t('editor.field_options.auto_number.retry')"
            @click="loadState"
          />
        </div>

        <p
          v-if="awaitingFirstSave"
          class="text-xs leading-5 text-ink-600"
          data-testid="auto-number-awaiting-save"
        >
          {{ t('editor.field_options.auto_number.activates_on_save') }}
        </p>

        <TextInput
          :id="`${idPrefix}-next`"
          name="next"
          :form="drafts"
          :label="t('editor.field_options.auto_number.next_label')"
          :help="t('editor.field_options.auto_number.next_help')"
          inputmode="numeric"
          autocomplete="off"
          dir="ltr"
          :max-char-limit="12"
          :disabled="inputsDisabled"
          :ui="TOUCH_INPUT"
          @update:model-value="onNextInput"
        />

        <div
          v-if="conflict && nextFreeValue"
          data-testid="auto-number-conflict"
        >
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            class="press-feedback min-h-11 sm:min-h-0"
            data-testid="auto-number-use-next-free"
            @click="useNextFree"
          >
            <i18n-t
              keypath="editor.field_options.auto_number.use_next_free"
              tag="span"
            >
              <template #value>
                <bdi
                  dir="ltr"
                  class="tabular-nums"
                >{{ nextFreeValue }}</bdi>
              </template>
            </i18n-t>
          </UButton>
        </div>

        <TextInput
          :id="`${idPrefix}-prefix`"
          ref="prefixInput"
          name="prefix"
          :form="drafts"
          :label="t('editor.field_options.auto_number.prefix_label')"
          :placeholder="t('editor.field_options.auto_number.prefix_placeholder')"
          :help="t('editor.field_options.auto_number.prefix_help')"
          autocomplete="off"
          :spellcheck="false"
          :max-char-limit="20"
          :disabled="inputsDisabled"
          :ui="TOUCH_INPUT"
          @update:model-value="onFormatInput"
        />

        <SelectInput
          :id="`${idPrefix}-digits`"
          name="min_digits"
          :form="drafts"
          :label="t('editor.field_options.auto_number.digits_label')"
          :options="digitOptions"
          :disabled="inputsDisabled"
          :ui="TOUCH_SELECT"
          @update:model-value="onFormatInput"
        />

        <!-- Mounted while empty, so screen readers hear what lands in it. -->
        <div
          aria-live="polite"
          class="space-y-2"
        >
          <p
            v-if="formChanged"
            class="text-xs leading-5 text-ink-600"
          >
            {{ t('editor.field_options.auto_number.form_changed') }}
          </p>
          <p
            v-if="checkError"
            class="text-xs leading-5 text-ink-600"
          >
            {{ t('editor.field_options.auto_number.check_error') }}
          </p>
          <p
            v-if="savedValue && !isDirty"
            class="text-xs leading-5 text-green-800"
            data-testid="auto-number-saved"
          >
            <i18n-t
              keypath="editor.field_options.auto_number.saved"
              tag="span"
            >
              <template #value>
                <bdi
                  dir="ltr"
                  class="font-semibold tabular-nums"
                >{{ savedValue }}</bdi>
              </template>
            </i18n-t>
          </p>
        </div>
        <p
          v-if="saveError"
          class="text-xs leading-5 text-red-700"
          role="alert"
          data-testid="auto-number-save-error"
        >
          {{ t('editor.field_options.auto_number.save_error') }}
        </p>

        <div
          v-if="isSavedForm && isDirty"
          class="flex flex-wrap items-center gap-2"
        >
          <UButton
            size="sm"
            color="primary"
            class="press-feedback min-h-11 sm:min-h-0"
            :loading="isSaving"
            :disabled="!canSave"
            data-testid="auto-number-save"
            :label="t('editor.field_options.auto_number.save')"
            @click="save"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="ghost"
            class="press-feedback min-h-11 sm:min-h-0"
            :disabled="isSaving"
            :label="t('editor.field_options.auto_number.cancel')"
            @click="cancelDrafts"
          />
        </div>

        <div class="space-y-1 text-xs leading-5 text-ink-500">
          <p v-if="footnote">
            {{ footnote }}
          </p>
          <p
            :id="`${idPrefix}-pdf-note`"
            class="flex flex-wrap items-center gap-x-1 outline-none"
            tabindex="-1"
            data-testid="auto-number-pdf-note"
          >
            <span>{{ printsOnPdf ? t('editor.field_options.auto_number.pdf_prints') : t('editor.field_options.auto_number.pdf_web_only') }}</span>
            <UButton
              v-if="!printsOnPdf"
              size="sm"
              color="primary"
              variant="link"
              class="press-feedback -ms-1 min-h-11 sm:min-h-0"
              data-testid="auto-number-print-on-pdf"
              :label="t('editor.field_options.auto_number.pdf_print_action')"
              @click="printOnPdf"
            />
          </p>
          <UButton
            v-if="canStartNewSeries"
            size="sm"
            color="primary"
            variant="link"
            class="press-feedback -ms-2.5 min-h-11 sm:min-h-0"
            icon="i-heroicons-arrow-path-rounded-square-20-solid"
            data-testid="auto-number-new-series"
            :label="t('editor.field_options.auto_number.new_series')"
            @click="startNewSeries"
          />
          <p
            v-if="canStartNewSeries"
            class="text-ink-500"
          >
            {{ t('editor.field_options.auto_number.new_series_help') }}
          </p>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup>
import { useDebounceFn } from '@vueuse/core'
import TextInput from '~/components/forms/core/TextInput.vue'
import SelectInput from '~/components/forms/core/SelectInput.vue'
import ProTag from '~/components/app/ProTag.vue'
import { formsApi } from '~/api/forms'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'
import {
  AUTO_NUMBER_MAX,
  autoNumberSettings,
  formatAutoNumber,
  isValidAutoNumberPrefix,
  normalizeAutoNumberPrefix,
  prefixForNewSeries,
  runningNumberPrints,
} from '~/lib/forms/auto-number'
import { applyAutoNumbering } from '~/lib/forms/auto-number-apply'
import { ltr } from '~/lib/bidi'
import { useWorkingFormStore } from '~/stores/working_form'

const props = defineProps({
  form: { type: Object, required: true },
  field: { type: Object, required: true },
})

const { t } = useI18n()
const workingFormStore = useWorkingFormStore()
const { current: currentWorkspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, currentWorkspace.value))
const { isAllowed: canUseGeneratedIds } = usePlanFeatureGate('generated_ids', { workspace: planWorkspace })

const idPrefix = computed(() => `auto-number-${props.field.id}`)
const headingId = computed(() => `${idPrefix.value}-title`)
const prefixInput = ref(null)

const DIGIT_CHOICES = [2, 3, 4, 5, 6, 7, 8]
// 44px controls on phones, the panel's own density from `sm` up.
const TOUCH_INPUT = { slots: { input: 'min-h-11 sm:min-h-0' } }
const TOUCH_SELECT = { slots: { button: 'min-h-11 sm:min-h-0' } }

const drafts = useForm({ next: '', prefix: '', min_digits: 0 })
const serverState = ref(null)
const isLoading = ref(false)
const loadError = ref(false)
const isChecking = ref(false)
const checkError = ref(false)
const checkResult = ref(null)
const isSaving = ref(false)
const saveError = ref(false)
const formChanged = ref(false)
const savedValue = ref(null)
const nextTouched = ref(false)
// The owner typed since the drafts were last filled from the server; until
// then a fresh server state may refill them.
const touched = ref(false)
const saveConflict = ref(null)

const isSavedForm = computed(() => Boolean(props.form?.id))
const liveField = computed(() => serverState.value?.fields?.find(field => field.id === props.field.id) ?? null)
// A field switched to numbering moments ago is not numbered on the server
// until the editor saves it; until then its numbering is local, like a new form's.
const isLive = computed(() => isSavedForm.value && liveField.value !== null)

// The PDF prints a running number unless the owner chose "רק בטופס" for the
// field (PdfDocumentModel); this panel says which, and undoes "רק בטופס" in one tap.
const printsOnPdf = computed(() => runningNumberPrints(props.field))
function printOnPdf() {
  if (Object.hasOwn(props.field, 'pdf_display_mode')) delete props.field.pdf_display_mode
  focusById(`${idPrefix.value}-pdf-note`)
}

const sharedWith = computed(() => (props.form?.properties || []).filter(property =>
  property?.id !== props.field.id
  && property?.type === 'text'
  && property?.generates_auto_increment_id,
))
const sharedNames = computed(() => sharedWith.value.map(property => `״${property.name}״`).join(', '))

/** The next number as typed, or null while it is not a whole number in range. */
const draftNext = computed(() => {
  const raw = String(drafts.next ?? '').trim()
  if (!/^\d{1,12}$/.test(raw)) return null
  const value = Number(raw)
  return value >= 1 && value <= AUTO_NUMBER_MAX ? value : null
})
const draftPrefix = computed(() => normalizeAutoNumberPrefix(drafts.prefix))
const draftDigits = computed(() => (Number(drafts.min_digits) > 0 ? Number(drafts.min_digits) : null))
const draftSettings = computed(() => ({ prefix: draftPrefix.value, minDigits: draftDigits.value }))

const prefixValid = computed(() => isValidAutoNumberPrefix(draftPrefix.value))
const draftsValid = computed(() => draftNext.value !== null && prefixValid.value)

const formatChanged = computed(() => {
  if (!isLive.value) return false
  return draftPrefix.value !== (liveField.value.prefix ?? null)
    || draftDigits.value !== (liveField.value.min_digits ?? null)
})
const nextChanged = computed(() => isLive.value && nextTouched.value && draftNext.value !== serverState.value?.next)
const isDirty = computed(() => formatChanged.value || nextChanged.value)

const conflict = computed(() => saveConflict.value?.conflict ?? checkResult.value?.conflict ?? null)
// A taken value is the next number's error: TextInput marks the input invalid
// and ties the sentence to it, so a screen reader hears why Save is off.
watch(conflict, (taken) => {
  if (taken?.value) {
    drafts.errors.set('next', t('editor.field_options.auto_number.taken', { value: ltr(taken.value) }))
  } else if (drafts.errors.has('next') && draftNext.value !== null) {
    drafts.errors.clear('next')
  }
})
// The server checked this exact change against the stored responses.
const checkVerified = computed(() => !isChecking.value && checkResult.value !== null && !conflict.value)
const nextFreeValue = computed(() => {
  const source = saveConflict.value ?? checkResult.value
  return source?.next_free_values?.find(value => value.id === props.field.id)?.value ?? null
})

// The outcome line has to stay true: a taken value is shown as taken, and a
// saved form whose numbering could not be read promises nothing.
const previewTaken = computed(() => Boolean(conflict.value?.value))
const stateUnknown = computed(() => isSavedForm.value && !serverState.value && !isLoading.value)
const previewLabel = computed(() => {
  if (previewTaken.value) return t('editor.field_options.auto_number.preview_taken')
  if (!isSavedForm.value) return t('editor.field_options.auto_number.preview_first')
  return isDirty.value
    ? t('editor.field_options.auto_number.preview_after_save')
    : t('editor.field_options.auto_number.preview_next')
})
const previewValue = computed(() => {
  if (previewTaken.value) return conflict.value.value
  if (stateUnknown.value) return '–'
  if (isLive.value && !isDirty.value) return liveField.value.next_value
  const number = draftNext.value ?? serverState.value?.next ?? 1
  return formatAutoNumber(draftSettings.value, number)
})
// Switched on in a saved form moments ago: the server numbers it once the
// editor saves the form, and only then can the panel move its counter.
const awaitingFirstSave = computed(() => isSavedForm.value && !isLive.value && Boolean(serverState.value) && !isLoading.value)
const footnote = computed(() => {
  if (isLive.value) return t('editor.field_options.auto_number.applies_from_next')
  return isSavedForm.value ? '' : t('editor.field_options.auto_number.unsaved_form')
})

const exampleNumber = computed(() => draftNext.value ?? serverState.value?.next ?? 44)
const digitOptions = computed(() => [
  { name: t('editor.field_options.auto_number.digits_none'), value: 0 },
  ...DIGIT_CHOICES.map(count => ({
    name: t('editor.field_options.auto_number.digits_option', {
      count,
      example: String(exampleNumber.value).padStart(count, '0'),
    }),
    value: count,
  })),
])

const inputsDisabled = computed(() => isSaving.value || (isSavedForm.value && (isLoading.value || !isLive.value)))
const canSave = computed(() => isDirty.value && draftsValid.value && !conflict.value
  && !isSaving.value && !isChecking.value && !props.form?.busy)
const canStartNewSeries = computed(() => isLive.value && !isDirty.value && (serverState.value?.next ?? 1) > 1)

function resetDrafts() {
  const settings = isLive.value
    ? { prefix: liveField.value.prefix, minDigits: liveField.value.min_digits }
    : autoNumberSettings(props.field)
  drafts.next = String(isLive.value ? serverState.value.next : (workingFormStore.pendingAutoNumberNext ?? serverState.value?.next ?? 1))
  drafts.prefix = settings.prefix ?? ''
  drafts.min_digits = settings.minDigits ?? 0
  drafts.errors.clear()
  nextTouched.value = false
  touched.value = false
  checkResult.value = null
  saveConflict.value = null
  checkError.value = false
}

let stateRequest = 0
function loadState() {
  const formId = props.form?.id
  if (!formId) {
    serverState.value = null
    return Promise.resolve()
  }
  const request = ++stateRequest
  isLoading.value = serverState.value === null
  loadError.value = false
  return formsApi.autoNumber.get(formId)
    .then((state) => {
      if (request !== stateRequest || props.form?.id !== formId) return
      serverState.value = state
      if (!touched.value) resetDrafts()
    })
    .catch(() => {
      if (request === stateRequest) loadError.value = true
    })
    .finally(() => {
      if (request === stateRequest) isLoading.value = false
    })
}

function validateDrafts() {
  drafts.errors.clear()
  if (draftNext.value === null) drafts.errors.set('next', t('editor.field_options.auto_number.invalid_next'))
  if (!prefixValid.value) drafts.errors.set('prefix', t('editor.field_options.auto_number.invalid_prefix'))
  return draftsValid.value
}

let checkRequest = 0
const runCheck = useDebounceFn(() => {
  if (!isLive.value || !isDirty.value || !validateDrafts()) {
    isChecking.value = false
    return
  }
  const request = ++checkRequest
  isChecking.value = true
  const payload = { next: draftNext.value }
  if (formatChanged.value) {
    payload.fields = [{ id: props.field.id, prefix: draftPrefix.value, min_digits: draftDigits.value }]
  }
  formsApi.autoNumber.preview(props.form.id, payload)
    .then((result) => {
      if (request === checkRequest) checkResult.value = result
    })
    .catch(() => {
      if (request === checkRequest) checkError.value = true
    })
    .finally(() => {
      if (request === checkRequest) isChecking.value = false
    })
}, 350)

function afterDraftChange() {
  // A check still in flight answers for the draft as it was; it must not land
  // on this one.
  checkRequest += 1
  savedValue.value = null
  saveError.value = false
  saveConflict.value = null
  checkResult.value = null
  checkError.value = false
  formChanged.value = false
  if (!isSavedForm.value) {
    applyLocally()
    return
  }
  if (!isLive.value) return
  if (!validateDrafts() || !isDirty.value) {
    isChecking.value = false
    return
  }
  isChecking.value = true
  runCheck()
}

function onNextInput() {
  touched.value = true
  nextTouched.value = true
  afterDraftChange()
}

function onFormatInput() {
  touched.value = true
  afterDraftChange()
}

/**
 * A form without an id has no responses, so nothing can collide: its numbering
 * goes into the field and the store, and the first save carries both.
 */
function applyLocally() {
  if (!validateDrafts()) return
  setOrRemove(props.field, 'auto_increment_prefix', draftPrefix.value)
  setOrRemove(props.field, 'auto_increment_min_digits', draftDigits.value)
  workingFormStore.setPendingAutoNumberNext(draftNext.value > 1 ? draftNext.value : null)
}

function setOrRemove(target, key, value) {
  if (value === null) {
    if (Object.hasOwn(target, key)) delete target[key]
  } else if (target[key] !== value) {
    target[key] = value
  }
}

function focusById(id) {
  nextTick(() => document.getElementById(id)?.focus())
}

function useNextFree() {
  const source = saveConflict.value ?? checkResult.value
  if (!source?.next_free) return
  drafts.next = String(source.next_free)
  touched.value = true
  nextTouched.value = true
  afterDraftChange()
  // The button goes away with the conflict; keep the keyboard where the value changed.
  focusById(`${idPrefix.value}-next`)
}

function cancelDrafts() {
  resetDrafts()
  focusById(`${idPrefix.value}-next`)
}

function startNewSeries() {
  drafts.prefix = prefixForNewSeries(drafts.prefix) ?? drafts.prefix
  drafts.next = '1'
  touched.value = true
  nextTouched.value = true
  afterDraftChange()
  nextTick(() => document.getElementById(`${idPrefix.value}-prefix`)?.focus())
}

function save() {
  if (!canSave.value) return
  isSaving.value = true
  saveError.value = false
  formChanged.value = false
  const change = {}
  if (nextChanged.value) change.next = draftNext.value
  if (formatChanged.value) {
    change.fields = [{ id: props.field.id, prefix: draftPrefix.value, min_digits: draftDigits.value }]
  }
  applyAutoNumbering(props.form, change, workingFormStore)
    .then((numbering) => {
      serverState.value = numbering
      resetDrafts()
      savedValue.value = numbering?.fields?.find(field => field.id === props.field.id)?.next_value ?? null
      focusById(`${idPrefix.value}-outcome`)
    })
    .catch((error) => {
      if (error?.data?.code === 'auto_number_taken') {
        saveConflict.value = error.data
        return
      }
      if (isFormRevisionFailure(error) || error?.message === 'invalid_save_response') {
        // Said until the next edit or save: the recheck must not wipe it.
        loadState().then(() => {
          afterDraftChange()
          formChanged.value = true
        })
        return
      }
      if (handlePlanLimitError(error)) return
      saveError.value = true
    })
    .finally(() => {
      isSaving.value = false
    })
}

watch(
  () => [props.form?.id, props.form?.definition_revision, props.field.id, props.field.generates_auto_increment_id],
  () => {
    if (isSavedForm.value) {
      loadState()
    } else {
      serverState.value = null
      resetDrafts()
    }
  },
  { immediate: true },
)
</script>

<style scoped>
.press-feedback {
  transition: transform var(--dur-fast) var(--ease-out);
}

.press-feedback:active:not(:disabled) {
  transform: scale(0.97);
}
</style>

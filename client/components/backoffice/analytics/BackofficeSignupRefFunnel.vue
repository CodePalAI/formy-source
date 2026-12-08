<template>
  <section
    class="min-w-0 max-w-full space-y-4 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-950"
    aria-labelledby="analytics-signup-ref-funnel-title"
    data-testid="signup-ref-funnel"
  >
    <header class="space-y-1">
      <h3
        id="analytics-signup-ref-funnel-title"
        class="font-semibold text-neutral-950 dark:text-neutral-50"
      >
        {{ t('admin.backoffice.signup_ref_funnel.title') }}
      </h3>
      <p class="text-sm leading-6 text-neutral-600 dark:text-neutral-400">
        {{ t('admin.backoffice.signup_ref_funnel.description') }}
      </p>
      <p
        :id="`${id}-timezone`"
        class="text-xs leading-6 text-neutral-500"
      >
        {{ t('admin.backoffice.signup_ref_funnel.timezone_note', { timezone: ACTIVATION_TIME_ZONE }) }}
      </p>
    </header>

    <VForm
      size="sm"
      form-class="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3"
      :aria-describedby="`${id}-timezone`"
      novalidate
      data-testid="signup-ref-form"
      @submit.prevent="apply"
    >
      <fieldset class="min-w-0 sm:col-span-2 xl:col-span-3">
        <legend class="mb-1 text-sm font-medium text-neutral-700 dark:text-neutral-300">
          {{ t('admin.backoffice.signup_ref_funnel.mode') }}
        </legend>
        <div class="inline-flex flex-wrap gap-2">
          <UButton
            v-for="mode in SIGNUP_REF_FUNNEL_MODES"
            :key="mode"
            type="button"
            color="neutral"
            :variant="draft.mode === mode ? 'solid' : 'outline'"
            :aria-pressed="draft.mode === mode ? 'true' : 'false'"
            :data-testid="`signup-ref-mode-${mode}`"
            @click="draft.mode = mode"
          >
            {{ t(`admin.backoffice.signup_ref_funnel.mode_${mode}`) }}
          </UButton>
        </div>
      </fieldset>
      <BackofficeReportDateFields
        v-if="draft.mode === 'range'"
        :draft="draft"
        :id-prefix="id"
        test-prefix="signup-ref"
        label-prefix="admin.backoffice.signup_ref_funnel."
        @change="Object.assign(draft, $event)"
      />
      <template v-else>
        <TextInput
          :id="`${id}-split`"
          :model-value="draft.split"
          name="signup_ref_split"
          native-type="date"
          :label="t('admin.backoffice.signup_ref_funnel.split')"
          :help="t('admin.backoffice.signup_ref_funnel.split_help')"
          :prevent-enter="false"
          required
          dir="ltr"
          data-testid="signup-ref-split"
          @update:model-value="draft.split = $event"
        />
        <TextInput
          :id="`${id}-window-days`"
          :model-value="draft.window_days"
          name="signup_ref_window_days"
          native-type="number"
          :min="1"
          :max="MAX_SIGNUP_REF_WINDOW_DAYS"
          :step="1"
          inputmode="numeric"
          :label="t('admin.backoffice.signup_ref_funnel.window_days')"
          :help="t('admin.backoffice.signup_ref_funnel.window_days_help', { max: MAX_SIGNUP_REF_WINDOW_DAYS })"
          :prevent-enter="false"
          required
          dir="ltr"
          data-testid="signup-ref-window-days"
          @update:model-value="draft.window_days = String($event ?? '')"
        />
        <div class="min-w-0">
          <TextInput
            :id="`${id}-as-of`"
            :model-value="draft.as_of"
            name="signup_ref_as_of"
            :label="t('admin.backoffice.signup_ref_funnel.as_of')"
            :help="t('admin.backoffice.signup_ref_funnel.as_of_help')"
            :prevent-enter="false"
            :max-char-limit="25"
            :spellcheck="false"
            autocomplete="off"
            required
            dir="ltr"
            data-testid="signup-ref-as-of"
            @update:model-value="draft.as_of = $event"
          />
          <UButton
            type="button"
            color="neutral"
            variant="link"
            size="xs"
            class="px-0"
            data-testid="signup-ref-set-now"
            @click="draft.as_of = activationNow()"
          >
            {{ t('admin.backoffice.signup_ref_funnel.set_now') }}
          </UButton>
        </div>
      </template>
      <TextInput
        :id="`${id}-prefix`"
        :model-value="draft.ref_prefix"
        name="signup_ref_prefix"
        :label="t('admin.backoffice.signup_ref_funnel.ref_prefix')"
        :help="t('admin.backoffice.signup_ref_funnel.ref_prefix_help')"
        :prevent-enter="false"
        :max-char-limit="96"
        :spellcheck="false"
        autocomplete="off"
        placeholder="home_"
        dir="ltr"
        data-testid="signup-ref-prefix"
        @update:model-value="draft.ref_prefix = $event"
      />
      <div class="flex flex-wrap items-center gap-2 sm:col-span-2 xl:col-span-3">
        <UButton
          type="submit"
          color="neutral"
          :loading="isBusy"
          :disabled="isBusy"
          data-testid="signup-ref-apply"
        >
          {{ t('admin.backoffice.signup_ref_funnel.apply') }}
        </UButton>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          icon="i-heroicons-arrow-path"
          :disabled="!appliedRequest || hasPendingEdits || isBusy"
          data-testid="signup-ref-refresh"
          @click="refresh"
        >
          {{ t('admin.backoffice.signup_ref_funnel.refresh') }}
        </UButton>
        <UButton
          v-if="hasPendingEdits && appliedDraft"
          type="button"
          color="neutral"
          variant="link"
          :disabled="isBusy"
          data-testid="signup-ref-restore"
          @click="Object.assign(draft, appliedDraft)"
        >
          {{ t('admin.backoffice.signup_ref_funnel.restore') }}
        </UButton>
      </div>
    </VForm>
    <p class="text-xs leading-6 text-neutral-500">
      {{ t('admin.backoffice.signup_ref_funnel.apply_note') }}
    </p>
    <UAlert
      v-if="validationError"
      color="error"
      variant="subtle"
      :title="t('admin.backoffice.signup_ref_funnel.invalid_selection')"
      :description="t(`admin.backoffice.signup_ref_funnel.validation_${validationError}`)"
      role="alert"
      data-testid="signup-ref-validation"
    />
    <p
      v-if="hasPendingEdits"
      class="border-s-2 border-neutral-300 ps-3 text-xs leading-6 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
      role="status"
      data-testid="signup-ref-pending-edits"
    >
      {{ t('admin.backoffice.signup_ref_funnel.pending_edits') }}
    </p>

    <div
      v-if="isBusy"
      class="space-y-3"
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid="signup-ref-loading"
    >
      <p class="text-sm text-neutral-500">
        {{ t('admin.backoffice.signup_ref_funnel.loading') }}
      </p>
      <USkeleton class="h-36 w-full rounded-lg" />
    </div>
    <UAlert
      v-else-if="displayedError"
      color="error"
      variant="subtle"
      :title="t(`admin.backoffice.signup_ref_funnel.error_${errorKind}_title`)"
      :description="t(`admin.backoffice.signup_ref_funnel.error_${errorKind}`)"
      role="alert"
      data-testid="signup-ref-error"
    />
    <BackofficeSignupRefFunnelResults
      v-else-if="report"
      :report="report"
      :locale="locale"
    />
    <p
      v-else
      class="border-t border-neutral-200 py-4 text-sm text-neutral-500 dark:border-neutral-800"
      data-testid="signup-ref-idle"
    >
      {{ t('admin.backoffice.signup_ref_funnel.idle') }}
    </p>
  </section>
</template>

<script setup>
import { useBackofficeSignupRefFunnel } from '~/composables/query/useBackoffice.js'
import { ACTIVATION_TIME_ZONE, activationNow } from '~/lib/backoffice/activation-range.js'
import {
  MAX_SIGNUP_REF_WINDOW_DAYS,
  SIGNUP_REF_FUNNEL_MODES,
  defaultSignupRefFunnelDraft,
  sameSignupRefFunnelRequest,
  signupRefFunnelDraftRequest,
  signupRefFunnelError,
} from '~/lib/backoffice/signup-ref-funnel.js'
import VForm from '~/components/forms/core/VForm.vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import BackofficeReportDateFields from './BackofficeReportDateFields.vue'
import BackofficeSignupRefFunnelResults from './BackofficeSignupRefFunnelResults.vue'

const DRAFT_FIELDS = ['mode', 'from', 'to', 'split', 'window_days', 'as_of', 'ref_prefix']

const { t, locale } = useI18n()
const id = useId()
const draft = reactive(defaultSignupRefFunnelDraft())
const appliedDraft = ref(null)
const appliedRequest = ref(null)
const validationError = ref('')
const requestError = ref(null)
const requesting = ref(false)
const { data, error, isError, isFetching, refetch } = useBackofficeSignupRefFunnel(appliedRequest)
const isBusy = computed(() => requesting.value || isFetching.value)
const hasPendingEdits = computed(() => appliedDraft.value !== null
  && DRAFT_FIELDS.some((field) => draft[field] !== appliedDraft.value[field]))
const displayedError = computed(() => requestError.value || (isError.value ? error.value : null))
const errorKind = computed(() => signupRefFunnelError(displayedError.value))
const report = computed(() => {
  if (isBusy.value || displayedError.value || !data.value || !appliedRequest.value) return null
  const window = data.value.mode === 'compare' ? data.value.after : data.value.window
  return sameSignupRefFunnelRequest(appliedRequest.value, {
    mode: data.value.mode,
    ref_prefix: data.value.ref_prefix,
    from: window.signup_from,
    to: window.signup_to_exclusive,
    split_at: data.value.split_at,
    window_days: data.value.window_days,
    as_of: window.observed_at,
  }) ? data.value : null
})

watch(draft, () => {
  validationError.value = ''
})

function requestSnapshot(request, selection) {
  requesting.value = true
  requestError.value = null
  validationError.value = ''
  appliedDraft.value = { ...selection }
  appliedRequest.value = { ...request }
  return refetch({ throwOnError: true })
    .catch((failure) => { requestError.value = failure })
    .finally(() => { requesting.value = false })
}

function apply() {
  if (isBusy.value) return
  const result = signupRefFunnelDraftRequest(draft)
  validationError.value = result.error
  if (!result.request) return
  return requestSnapshot(result.request, draft)
}

function refresh() {
  if (isBusy.value || hasPendingEdits.value || !appliedRequest.value) return
  return requestSnapshot(appliedRequest.value, appliedDraft.value)
}
</script>

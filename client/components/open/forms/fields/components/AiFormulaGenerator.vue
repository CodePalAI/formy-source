<template>
  <div v-if="aiAvailable && authenticated">
    <UPopover
      v-if="userCanUseAi"
      v-model:open="isPopoverOpen"
      arrow
      :content="{ align: 'start', side: 'bottom' }"
    >
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-heroicons-sparkles"
        :loading="loading"
        class="min-h-11"
      >
        {{ $t('editor.field_options.computed.ai_button') }}
        <ProTag
          v-if="isExhausted && aiUpgradePlan && canUpgradeQuota"
          scenario="ai_generations"
          :plan="aiUpgradePlan"
          :allowed="false"
          :interactive="false"
        />
      </UButton>

      <template #content>
        <div class="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-80 overflow-y-auto overscroll-contain p-4">
          <p class="text-sm font-medium">
            {{ $t('editor.field_options.computed.ai_title') }}
          </p>
          <p class="mt-1 text-xs text-ink-500">
            {{ $t('editor.field_options.computed.ai_description') }}
          </p>

          <template v-if="isExhausted">
            <p class="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
              {{ quotaExhaustedTitle }}
            </p>
            <p
              v-if="!canUpgradeQuota"
              class="mt-2 text-xs leading-5 text-ink-600"
            >
              {{ quotaExhaustedBody }}
            </p>
            <UButton
              v-if="canUpgradeQuota"
              class="mt-3"
              block
              icon="i-heroicons-sparkles"
              data-testid="ai-formula-exhausted-upgrade"
              @click="openAiUpgrade"
            >
              {{ $t('ai_quota.exhausted_cta') }}
              <ProTag
                v-if="aiUpgradePlan"
                scenario="ai_generations"
                :plan="aiUpgradePlan"
                :allowed="false"
                :interactive="false"
              />
            </UButton>
          </template>

          <template v-else>
            <textarea
              v-model="prompt"
              :dir="fieldDir(prompt)"
              :disabled="loading"
              name="formula_prompt"
              autocomplete="off"
              rows="3"
              class="mt-3 w-full rounded-md border border-ink-300 bg-white px-3 py-2 text-base text-ink-900 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:text-sm"
              :placeholder="$t('editor.field_options.computed.ai_placeholder')"
              :aria-label="$t('editor.field_options.computed.ai_title')"
            />

            <!-- Only fields a formula could actually reference are listed. An
                 author asking for "סך הכול" when the form has no number fields
                 would otherwise wait for a refusal round-trip. -->
            <p
              v-if="!referenceOptions.length"
              class="mt-2 text-xs text-amber-700"
            >
              {{ $t('editor.field_options.computed.ai_no_fields') }}
            </p>

            <UButton
              class="mt-3"
              block
              icon="i-heroicons-sparkles"
              :label="$t('editor.field_options.computed.ai_submit')"
              :loading="loading"
              :disabled="!canSubmit"
              @click="generate"
            />

            <p v-if="hasQuotaFigure" class="pt-2 text-center text-[11px] tabular-nums text-ink-500">
              {{ quotaSentence }}
            </p>
          </template>

          <!-- The model's Hebrew sentence, whether it wrote a formula or
               explained why it could not. Showing the refusal verbatim is the
               only way an author learns which part of their request the
               grammar cannot express. -->
          <div
            v-if="message"
            class="mt-3 rounded-md px-3 py-2 text-xs"
            :class="messageIsError
              ? 'bg-red-50 text-red-700'
              : 'bg-ink-50 text-ink-700'"
            aria-live="polite"
          >
            {{ message }}
          </div>
        </div>
      </template>
    </UPopover>

    <UTooltip
      v-else
      :text="$t('editor.field_options.computed.ai_upgrade_tooltip')"
      arrow
    >
      <UButton
        color="neutral"
        variant="outline"
        size="xs"
        icon="i-heroicons-lock-closed"
        :label="$t('editor.field_options.computed.ai_button')"
        class="min-h-11"
        @click="openAiUpgrade"
      />
    </UTooltip>
  </div>
</template>

<script setup>
import { formsApi } from '~/api/forms'
import { contractQuotaRefusal, useAiQuota } from '~/composables/forms/useAiQuota'
import { useAiQuotaText } from '~/composables/forms/useAiQuotaText'
import { handlePlanLimitError, openPlanLimitUpgrade } from '~/composables/usePlanLimitUpgrade'
import { useIsAuthenticated } from '~/composables/useAuthFlow'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag'
import { readableServerMessage } from '~/lib/server-message.js'
import { fieldDir } from '~/lib/bidi.js'
import { isTransientPollError } from '~/lib/forms/ai-poll.js'
import ProTag from '~/components/app/ProTag.vue'
import { minimumTierForPlanLimit } from '~/lib/plan/limit-gates'

const props = defineProps({
  /** Id of the computed field being authored, so the API can reject self-reference. */
  fieldId: { type: String, default: null },
  /** Current formula, treated by the prompt as an edit target when non-empty. */
  formula: { type: String, default: '' },
  /** `{ id, name, type }` for every field the formula may reference. */
  referenceOptions: { type: Array, default: () => [] },
  /** Form title, used only as prompt context. */
  formTitle: { type: String, default: '' },
  /** Persisted form id, when this formula request can be linked immediately. */
  formId: { type: [Number, String], default: null },
})

const emit = defineEmits(['accepted', 'generated'])

const { t } = useI18n()
const { isAuthenticated: authenticated } = useIsAuthenticated()
const { current: workspace } = useCurrentWorkspace()
const aiAvailable = useFeatureFlagRef('ai_features', false)
const userCanUseAi = computed(() => Boolean(workspace.value?.features?.ai_generation))
// The workspace on screen. Inside an organisation's workspace its contract,
// not the author's own plan, decides what AI may do and pays for it. With a
// form id the server goes by the form's own workspace.
const aiWorkspaceId = computed(() => workspace.value?.id || null)
const {
  quota,
  remaining,
  isContract,
  isExhausted,
  apply: applyQuota,
  refresh: refreshQuota,
} = useAiQuota({ workspaceId: aiWorkspaceId })
const {
  isContract: isContractQuota,
  hasFigure: hasQuotaFigure,
  remainingSentence: quotaSentence,
  exhaustedTitle: quotaExhaustedTitle,
  exhaustedBody: quotaExhaustedBody,
  canUpgrade: canUpgradeQuota,
} = useAiQuotaText({ quota, remaining, isContract })
const aiUpgradePlan = computed(() => quota.value?.target_plan || minimumTierForPlanLimit(
  'ai_generations_per_month',
  Number(quota.value?.used ?? quota.value?.limit ?? 0) + 1,
  { currentTier: workspace.value?.plan_tier },
))

// The queue job is allowed 180 seconds. Keep polling through that window plus a
// small delivery margin rather than declaring failure while the server is still
// legitimately working.
const MAX_POLL_ATTEMPTS = 105
const POLL_INTERVAL_MS = 2000

const popoverOpen = ref(false)
const isPopoverOpen = computed({
  get: () => popoverOpen.value,
  set: (open) => {
    if (open && isExhausted.value) {
      openAiUpgrade()
      return
    }
    popoverOpen.value = open
  },
})
const loading = ref(false)
const prompt = ref('')
const message = ref('')
const messageIsError = ref(false)

const activeRequestId = ref(null)
const pollAttempts = ref(0)
let pollTimeoutId = null

const canSubmit = computed(() => Boolean(prompt.value.trim()) && !loading.value)

watch(isPopoverOpen, (open) => {
  if (open && userCanUseAi.value) refreshQuota()
})

/**
 * The field list is sent from the editor rather than read server-side, because
 * a formula is normally written against unsaved edits: the author adds two
 * number fields and immediately asks for their sum.
 */
const buildContext = () => ({
  title: props.formTitle ?? '',
  field_id: props.fieldId,
  existing_formula: props.formula ?? '',
  available_fields: props.referenceOptions.map((option) => ({
    id: option.id,
    name: option.name,
    type: option.type ?? 'number',
  })),
})

const generate = () => {
  if (!canSubmit.value) return

  if (!userCanUseAi.value) {
    openAiUpgrade()
    return
  }
  if (isExhausted.value) {
    openAiUpgrade()
    return
  }

  loading.value = true
  message.value = ''
  messageIsError.value = false
  pollAttempts.value = 0
  const requestFormId = props.formId ?? null

  formsApi.ai
    .generateFormula({
      formula_prompt: prompt.value.trim(),
      ...(requestFormId ? { form_id: requestFormId } : {}),
      ...(!requestFormId && aiWorkspaceId.value ? { workspace_id: aiWorkspaceId.value } : {}),
      context: buildContext(),
    })
    .then((data) => {
      applyQuota(data.ai_usage)
      activeRequestId.value = data.ai_form_completion_id
      if (!requestFormId) emit('accepted', data.ai_form_completion_id)
      poll(data.ai_form_completion_id)
    })
    .catch((error) => {
      if (handlePlanLimitError(error)) {
        loading.value = false
        return
      }
      fail(readableServerMessage(error) ?? t('editor.field_options.computed.ai_failed'))
    })
}

const poll = (generationId) => {
  if (!activeRequestId.value) {
    loading.value = false
    return
  }

  if (pollAttempts.value >= MAX_POLL_ATTEMPTS) {
    fail(t('editor.field_options.computed.ai_timeout'))
    return
  }

  pollAttempts.value += 1

  formsApi.ai
    .get(generationId)
    .then((data) => {
      const completion = data.ai_form_completion

      if (completion.status === 'completed') {
        onCompleted(completion.result)
        return
      }

      if (completion.status === 'failed') {
        // Provider/job failures are refunded server-side, so replace the
        // post-acceptance count with the refunded position.
        refreshQuota()
        fail(completion.error || t('editor.field_options.computed.ai_failed'))
        return
      }

      pollTimeoutId = setTimeout(() => poll(generationId), POLL_INTERVAL_MS)
    })
    .catch((error) => {
      // Same as the other AI pollers: a read that never got an answer says
      // nothing about the job, so ask again within the attempt budget.
      if (isTransientPollError(error) && activeRequestId.value) {
        pollTimeoutId = setTimeout(() => poll(generationId), POLL_INTERVAL_MS)
        return
      }
      fail(readableServerMessage(error) ?? t('editor.field_options.computed.ai_failed'))
    })
}

const onCompleted = (rawResult) => {
  cancel()

  const result = parseResult(rawResult)

  if (!result) {
    message.value = t('editor.field_options.computed.ai_failed')
    messageIsError.value = true
    return
  }

  // A refusal arrives as a completed generation carrying a Hebrew explanation.
  // It is shown in place rather than as an error toast, so the author can edit
  // their description without reopening the popover.
  if (!result.success) {
    message.value = result.explanation || t('editor.field_options.computed.ai_not_expressible')
    messageIsError.value = true
    return
  }

  emit('generated', {
    formula: result.formula,
    name: result.name,
    explanation: result.explanation,
  })

  message.value = result.explanation || ''
  messageIsError.value = false
  prompt.value = ''
}

/**
 * `result` is a JSON column that the API returns unparsed, matching the other
 * AI generators. A malformed payload must not throw inside the poll callback,
 * where it would leave the button spinning forever.
 */
const parseResult = (rawResult) => {
  if (!rawResult) return null
  if (typeof rawResult === 'object') return rawResult

  try {
    return JSON.parse(rawResult)
  } catch {
    return null
  }
}

const fail = (text) => {
  cancel()
  message.value = text
  messageIsError.value = true
}

function cancel() {
  activeRequestId.value = null
  pollAttempts.value = 0
  loading.value = false
  if (pollTimeoutId) {
    clearTimeout(pollTimeoutId)
    pollTimeoutId = null
  }
}

function openAiUpgrade() {
  if (!userCanUseAi.value) {
    useAppModals().openUserSettings('billing')
    return
  }
  // An organisation's pool is extended by a pack from Formy, not a plan.
  if (isContractQuota.value) {
    openPlanLimitUpgrade(contractQuotaRefusal(quota.value))
    return
  }
  openPlanLimitUpgrade({
    type: 'plan_limit',
    code: 'ai_generations',
    target_plan: aiUpgradePlan.value,
  })
}

onBeforeUnmount(cancel)
</script>

<template>
  <div v-if="aiAvailable && authenticated">
    <UPopover v-if="userCanUseAi" v-model:open="isPopoverOpen" arrow :content="popoverContent">
      <UTooltip text="הוספת שאלה בעזרת בינה מלאכותית" arrow>
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-heroicons-sparkles"
          :loading="loading"
          aria-label="הוספת שאלה בעזרת בינה מלאכותית"
        >
          <ProTag
            v-if="isExhausted && aiUpgradePlan && canUpgradeQuota"
            scenario="ai_generations"
            :plan="aiUpgradePlan"
            :allowed="false"
            :interactive="false"
          />
        </UButton>
      </UTooltip>

      <template #content>
        <div class="p-4 w-72">
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <p class="text-sm font-medium">הוספת שדה בעזרת בינה מלאכותית</p>
            </div>

            <p class="text-xs text-neutral-500">
              המערכת תיצור שדות חדשים לפי התיאור שתספקו.
            </p>

            <!-- Out of allowance: offer the upgrade instead of a box whose
                 submit is certain to be refused. -->
            <template v-if="isExhausted">
              <p class="rounded-md bg-amber-50 px-2.5 py-2 text-xs leading-5 text-amber-800">
                {{ quotaExhaustedTitle }}
              </p>
              <p
                v-if="!canUpgradeQuota"
                class="mt-2 text-xs leading-5 text-neutral-600"
              >
                {{ quotaExhaustedBody }}
              </p>
              <UButton
                v-if="canUpgradeQuota"
                class="mt-2"
                icon="i-heroicons-sparkles"
                block
                data-testid="ai-field-exhausted-upgrade"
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
              <TextAreaInput
                name="fields_prompt" 
                :disabled="loading" 
                :form="aiFields"
                placeholder="תארו את השאלה שתרצו להוסיף בעזרת בינה מלאכותית..."
              />

              <UButton
                class="mt-2"
                icon="i-heroicons-sparkles"
                label="יצירה"
                block
                :loading="loading"
                :disabled="!aiFields.fields_prompt?.trim() || loading"
                @click="handleGenerate"
              />

              <p v-if="hasQuotaFigure" class="pt-1 text-center text-[11px] tabular-nums text-neutral-400">
                {{ quotaSentence }}
              </p>
            </template>
          </div>
        </div>
      </template>
    </UPopover>

    <UTooltip v-else :text="$t('editor.ai_chat.locked_body')" arrow>
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-heroicons-lock-closed"
        :aria-label="$t('editor.ai_chat.locked_cta')"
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
import { readableServerMessage } from '~/lib/server-message.js'
import { isTransientPollError } from '~/lib/forms/ai-poll.js'
import ProTag from '~/components/app/ProTag.vue'
import { minimumTierForPlanLimit } from '~/lib/plan/limit-gates'

defineProps({
  popoverContent: {
    type: Object,
    default: () => ({
      align: 'start',
      side: 'left',
    }),
  },
})

const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)
const { isAuthenticated: authenticated } = useIsAuthenticated()
const { current: workspace } = useCurrentWorkspace()
const aiAvailable = useFeatureFlagRef('ai_features', false)
const userCanUseAi = computed(() => Boolean(workspace.value?.features?.ai_generation))
// The workspace the form lives in. Inside an organisation's workspace its
// contract, not the author's own plan, decides what AI may do and pays for it.
const aiWorkspaceId = computed(() => form.value?.workspace_id || workspace.value?.id || null)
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
const aiRequestId = ref(null)
const pollAttempts = ref(0)
let pollTimeoutId = null
// Every 4 seconds, for a little longer than the server job's 300 second
// timeout, so a job that runs out reports its failure before this gives up.
const MAX_POLL_ATTEMPTS = 80
const aiFields = useForm({
  fields_prompt: '',
  current_form_structure: null
})

// Read when the popover is opened rather than on mount: this control sits in
// the editor toolbar on every form, and a fetch per editor load would spend a
// request on a counter nobody has asked to see.
watch(isPopoverOpen, (open) => {
  if (open && userCanUseAi.value) refreshQuota()
})

// Read the structure when the request is made, not on mount. The editor mounts
// this toolbar control before the form finishes loading (so `properties` may
// still be undefined), and every block added after mount would otherwise be
// missing from the prompt.
const currentFormStructure = () => {
  if (!form.value) return null

  return {
    title: form.value.title,
    // The id is what lets a generated `computed` formula point at a real
    // block: the prompt turns these into short refs and resolves them back
    // afterwards. Without it a formula would reference nothing.
    properties: (form.value.properties ?? []).map(property => ({
      id: property.id,
      name: property.name,
      type: property.type
    }))
  }
}

const handleGenerate = () => {
  if (loading.value) return

  if (!userCanUseAi.value) {
    openAiUpgrade()
    return
  }

  // Known to be out: ask for the upgrade rather than spending a round trip on
  // a request the server will refuse.
  if (isExhausted.value) {
    openAiUpgrade()
    return
  }

  if (!aiFields.fields_prompt) {
    useAlert().warning('תארו את השדות שברצונכם להוסיף בעזרת AI.')
    return
  }
    
  loading.value = true
  aiRequestId.value = null
  pollAttempts.value = 0
  aiFields.current_form_structure = currentFormStructure()
  const presentationStyle = form.value?.presentation_style || 'classic'
  const requestFormId = form.value?.id ?? null
  formsApi.ai.generateFields({
    ...aiFields.data(),
    ...(requestFormId ? { form_id: requestFormId } : {}),
    ...(!requestFormId && aiWorkspaceId.value ? { workspace_id: aiWorkspaceId.value } : {}),
    generation_params: { presentation_style: presentationStyle }
  }).then(data => {
    applyQuota(data.ai_usage)
    aiRequestId.value = data.ai_form_completion_id
    if (!requestFormId) workingFormStore.trackAiCompletion(data.ai_form_completion_id)
    fetchGeneratedForm(data.ai_form_completion_id)
  }).catch(error => {
    console.error('Failed to add new field(s):', error)
    if (handlePlanLimitError(error)) {
      loading.value = false
      return
    }
    useAlert().error(readableServerMessage(error) ?? 'הוספת השדות נכשלה.')
    loading.value = false
  })
}

const fetchGeneratedForm = (generationId) => {
  // If aiRequestId is null, it means we cancelled the request
  if (!aiRequestId.value) {
    loading.value = false
    return
  }

  const checkFormStatus = () => {
    // If aiRequestId is null, it means we cancelled the request
    if (!aiRequestId.value) {
      loading.value = false
      return
    }

    if (pollAttempts.value >= MAX_POLL_ATTEMPTS) {
      cancelGeneration()
      useAlert().error('יצירת השדות נמשכת יותר מהצפוי. נסו שוב.')
      return
    }

    pollAttempts.value += 1

    formsApi.ai.get(generationId).then(data => {
      if (data.ai_form_completion.status === 'completed') {
        // Only proceed if we haven't cancelled
        if (aiRequestId.value) {
          if (workingFormStore.addGeneratedFields(JSON.parse(data.ai_form_completion.result), workspace.value) === false) {
            cancelGeneration()
            return
          }
        }
        loading.value = false
        aiRequestId.value = null
        isPopoverOpen.value = false
        useAlert().success('השדות נוספו בהצלחה.')
        aiFields.fields_prompt = ''
      } else if (data.ai_form_completion.status === 'failed') {
        useAlert().error('משהו השתבש, נסו שוב.')
        // Refunded server-side, so the count taken at acceptance is stale.
        refreshQuota()
        cancelGeneration()
      } else {
        // Call itself again after 4 seconds if form is not yet ready
        pollTimeoutId = setTimeout(checkFormStatus, 4000)
      }
    }).catch(error => {
      // A read that never got an answer, such as a dropped connection or a 502
      // mid-deploy, says nothing about the job. It keeps running and was
      // already charged, so ask again within the same attempt budget rather
      // than throwing the fields away.
      if (isTransientPollError(error) && aiRequestId.value) {
        pollTimeoutId = setTimeout(checkFormStatus, 4000)
        return
      }
      console.error(error)
      useAlert().error(readableServerMessage(error) ?? 'הוספת השדות נכשלה.')
      cancelGeneration()
    })
  }

  // Call the function immediately
  checkFormStatus()
}

function cancelGeneration() {
  aiRequestId.value = null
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

onBeforeUnmount(cancelGeneration)
</script> 
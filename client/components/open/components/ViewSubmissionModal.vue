<template>
  <USlideover
    v-model:open="isModalOpen"
    :side="isRtl ? 'left' : 'right'"
    :title="$t('forms.submissions.view_title')"
    :description="$t('forms.submissions.detail.description')"
    :content="{ id: detailId, 'data-testid': 'submission-detail-dialog' }"
    :ui="{
      content: 'w-full sm:max-w-2xl',
      header: 'pe-14',
      wrapper: 'min-w-0 flex-1',
      body: 'p-4 sm:p-6',
      footer: 'justify-between gap-2',
    }"
    @after:leave="restoreFocus"
  >
    <template #description>
      <span v-if="submittedAtLabel" dir="auto">{{ submittedAtLabel }}</span>
      <span v-else>{{ $t('forms.submissions.detail.description') }}</span>
    </template>

    <template #actions>
      <FormExportModal
        v-if="submission"
        ref="exportControl"
        :form="form"
        :submission="submission"
        :total-count="1"
        :filtered-count="1"
      />
    </template>

    <template #body>
      <template v-if="submission">
        <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-sm font-medium text-highlighted">
              {{ $t('forms.submissions.overview.reference', { id: submission.id }) }}
            </p>
            <!-- Formy batch fill: a response the owner made from the form's list. -->
            <p
              v-if="batchFillCreator"
              class="mt-1 flex items-center gap-1.5 text-sm text-muted"
              data-testid="submission-batch-fill-provenance"
            >
              <UIcon
                name="i-heroicons-queue-list"
                class="size-4 shrink-0"
                aria-hidden="true"
              />
              <span>{{ $t('forms.submissions.detail.batch_fill', { name: batchFillCreator }) }}</span>
            </p>
          </div>
          <div class="flex items-center gap-2">
            <UButton
              v-if="verificationUrl"
              :to="verificationUrl"
              target="_blank"
              rel="noopener"
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-heroicons-shield-check"
              :label="$t('forms.submissions.actions.verify_signature')"
              data-testid="submission-verify-signature"
            />
            <UButton
              v-if="canManage"
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-lucide-pencil"
              :label="$t('forms.submissions.actions.edit')"
              @click="$emit('edit', submission)"
            />
          </div>
        </div>

        <div v-if="signing" class="mb-6 rounded-lg border border-default bg-elevated/50 p-4">
          <SigningTimeline
            :signing="signing"
            :form-id="form.id"
            :submission-id="submission.id"
            :submission-version="submissionVersion"
            :can-manage="canManage"
            @changed="$emit('signing-changed')"
          />
        </div>
        <SubmissionPaymentPanel
          v-if="payment && form.id"
          class="mb-6"
          :payment="payment"
          :form-id="form.id"
          :submission-id="submission.id"
          :can-manage="canManage"
          @changed="$emit('payment-changed')"
        />
        <SubmissionEvidencePanel
          v-if="submission.id && form.id"
          class="mb-6"
          :form-id="form.id"
          :submission-id="submission.id"
          :expected="evidenceExpected"
        />

        <UFormField :label="$t('forms.submissions.detail.search_label')" class="mb-5">
          <UInput
            v-model="fieldSearch"
            :dir="fieldDir(fieldSearch)"
            class="w-full"
            icon="i-lucide-search"
            :placeholder="$t('forms.submissions.detail.search_placeholder')"
            data-testid="submission-field-search"
          >
            <template v-if="fieldSearch" #trailing>
              <UButton
                color="neutral"
                variant="link"
                size="xs"
                icon="i-lucide-x"
                :aria-label="$t('forms.submissions.clear_search')"
                @click="fieldSearch = ''"
              />
            </template>
          </UInput>
        </UFormField>

        <dl class="divide-y divide-default" data-testid="submission-answers">
          <div v-for="(field, index) in visibleFields" :key="field.id" class="py-4 first:pt-0">
            <dt :id="`${detailId}-field-${index}`" class="mb-2 text-sm font-medium text-muted">
              {{ field.header || field.id }}
              <span v-if="field.isRemoved" class="ms-2 text-xs">{{ $t('forms.submissions.detail.removed') }}</span>
            </dt>
            <dd
              :aria-labelledby="`${detailId}-field-${index}`"
              class="submission-answer min-w-0 whitespace-pre-wrap break-words text-sm leading-relaxed text-default"
            >
              <component
                :is="resolveSubmissionFieldComponent(field)"
                v-if="hasSubmissionValue(submission[field.id])"
                :property="field"
                :value="submission[field.id]"
                v-bind="{ ...extraCellProps(field, submission, form), ...(field.type === 'repeater' ? { detailed: true } : {}) }"
              />
              <span v-else class="text-muted">{{ $t('forms.submissions.detail.unanswered') }}</span>
            </dd>
          </div>
        </dl>
        <p v-if="visibleFields.length === 0" class="py-8 text-center text-sm text-muted" role="status">
          {{ $t('forms.submissions.detail.no_fields') }}
        </p>
      </template>
      <p v-else class="py-12 text-center text-sm text-muted" role="status">
        {{ $t('forms.submissions.detail.unavailable') }}
      </p>
    </template>

    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        :icon="previousIcon"
        :label="$t('forms.buttons.previous')"
        :disabled="currentIndex <= 0"
        @click="goToPrevious"
      />
      <p v-if="submission" class="text-center text-xs tabular-nums text-muted" aria-live="polite">
        {{ $t('forms.submissions.detail.position', { current: currentIndex + 1, total: totalSubmissions }) }}
      </p>
      <UButton
        color="neutral"
        variant="outline"
        :trailing-icon="nextIcon"
        :label="$t('forms.buttons.next')"
        :disabled="currentIndex < 0 || currentIndex >= totalSubmissions - 1"
        @click="goToNext"
      />
    </template>
  </USlideover>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { fieldDir } from '~/lib/bidi.js'
import SigningTimeline from '~/components/signing/SigningTimeline.vue'
import SubmissionEvidencePanel from '~/components/evidence/SubmissionEvidencePanel.vue'
import SubmissionPaymentPanel from '~/components/payments/SubmissionPaymentPanel.vue'
import FormExportModal from '~/components/open/forms/FormExportModal.vue'
import { extraCellProps, resolveSubmissionFieldComponent } from '~/components/open/tables/submissionFieldComponents'
import { hasSubmissionValue, submissionFields } from '~/lib/forms/submissionPresentation'
import { reviewedOwnerSubmission, SubmissionVersionError } from '~/lib/forms/submission-revision'
import { batchFillCreator as creatorFromBatchFill } from '~/lib/forms/batchFillProvenance'
import { paymentOf } from '~/lib/forms/payments/owner-payment.js'
import { isProviderPaymentBlock } from '~/lib/forms/payments/resolvePaymentAmount.js'

const props = defineProps({
  submissionId: { type: Number, default: 0 },
  data: { type: Array, default: () => [] },
  show: { type: Boolean, required: true },
  form: { type: Object, required: true },
  canManage: { type: Boolean, default: false },
})

const emit = defineEmits(['close', 'edit', 'signing-changed', 'payment-changed'])
// Only an opted-in form shows the evidence panel while it loads or fails;
// any other submission shows it once the response says it is protected.
const evidenceExpected = computed(() => props.form?.signing_evidence_profile === 'protected')
const route = useRoute()
const router = useRouter()
const { locale } = useI18n()
const detailId = useId()
const exportControl = ref(null)
const fieldSearch = ref('')
const activeId = ref(props.submissionId)
const triggerElement = shallowRef(null)
const isRtl = computed(() => ['he', 'ar'].includes(locale.value))
const previousIcon = computed(() => isRtl.value ? 'i-lucide-chevron-right' : 'i-lucide-chevron-left')
const nextIcon = computed(() => isRtl.value ? 'i-lucide-chevron-left' : 'i-lucide-chevron-right')
const isModalOpen = computed({
  get: () => props.show,
  set: (value) => { if (!value) emit('close') },
})

// A refresh must not swap the response being read just because its index changed.
const currentIndex = computed(() => props.data.findIndex(row => row.id === activeId.value))
const submission = computed(() => props.data[currentIndex.value])
const totalSubmissions = computed(() => props.data.length)
const signing = computed(() => submission.value?.signing_status ?? null)
const payment = computed(() => paymentOf(submission.value))
const submissionVersion = computed(() => {
  try {
    return reviewedOwnerSubmission(props.form, submission.value)
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    return null
  }
})
const verificationUrl = computed(() => {
  if (!submission.value?.is_signed || !submission.value?.submission_id) return null
  return { path: '/verify', query: { ref: submission.value.submission_id } }
})
// A provider payment block has no answer of its own: the payment panel tells it.
const fields = computed(() => submissionFields(props.form).filter(field => !isProviderPaymentBlock(field) && (
  !field.isRemoved || hasSubmissionValue(submission.value?.[field.id])
)))
const visibleFields = computed(() => {
  const query = fieldSearch.value.trim().toLocaleLowerCase()
  return fields.value.filter(field => !query || String(field.header || field.id).toLocaleLowerCase().includes(query))
})

const batchFillCreator = computed(() => creatorFromBatchFill(submission.value))

const submittedAtLabel = computed(() => {
  const raw = submission.value?.created_at
  if (!raw) return ''
  return formatDateTime(raw, isRtl.value ? 'he-IL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })
})

function updateUrlWithSubmission(id) {
  const query = { ...route.query }
  if (id) query.view = id
  else delete query.view
  router.replace({ query })
}

watch(() => props.show, (show) => {
  if (show) {
    triggerElement.value = document.activeElement
    activeId.value = props.submissionId
    fieldSearch.value = ''
    updateUrlWithSubmission(activeId.value)
  } else {
    updateUrlWithSubmission(null)
  }
})

watch(() => props.submissionId, (id) => {
  if (props.show) activeId.value = id
})

watch(() => submission.value?.id, (id) => {
  if (props.show && id) {
    fieldSearch.value = ''
    updateUrlWithSubmission(id)
  }
})

function goToPrevious() {
  if (currentIndex.value > 0) activeId.value = props.data[currentIndex.value - 1].id
}

function goToNext() {
  if (currentIndex.value >= 0 && currentIndex.value < totalSubmissions.value - 1) {
    activeId.value = props.data[currentIndex.value + 1].id
  }
}

function restoreFocus() {
  const target = triggerElement.value?.isConnected
    ? triggerElement.value
    : document.querySelector('[data-testid="submissions-table"]')
  target?.focus({ preventScroll: true })
}

function canUseArrowShortcut() {
  if (!props.show || exportControl.value?.isOpen) return false
  const dialogs = document.querySelectorAll('[role="dialog"][data-state="open"]')
  return dialogs[dialogs.length - 1]?.id === detailId
}

defineShortcuts({
  arrowleft: () => {
    if (canUseArrowShortcut()) isRtl.value ? goToNext() : goToPrevious()
  },
  arrowright: () => {
    if (canUseArrowShortcut()) isRtl.value ? goToPrevious() : goToNext()
  },
})
</script>

<style scoped>
.submission-answer :deep(table) {
  max-width: 100%;
}

.submission-answer :deep(img) {
  max-width: 100%;
}
</style>

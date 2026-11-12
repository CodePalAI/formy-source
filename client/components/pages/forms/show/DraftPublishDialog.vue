<template>
  <UModal
    v-model:open="open"
    :title="dialogTitle"
    :description="dialogDescription"
    :dismissible="!isBusy"
    :ui="{ content: 'sm:max-w-lg' }"
    data-testid="draft-publish-dialog"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert
          v-if="dialogState === 'confirm'"
          color="primary"
          variant="subtle"
          icon="i-heroicons-globe-alt"
          :title="$t('forms.show.publish_dialog.visibility_title')"
          :description="$t('forms.show.publish_dialog.visibility_description')"
        />

        <template v-else-if="dialogState === 'verification'">
          <!-- No explanatory alert above the input. The modal title and
               description already say what is needed and where the code went;
               a third block of prose between the ask and the box the author
               has to type in only delays them. -->
          <div class="space-y-2">
            <UFormField
              :label="$t('forms.show.publish_dialog.code_label')"
              :error="codeError"
            >
              <UInput
                v-model="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                dir="ltr"
                maxlength="8"
                size="lg"
                class="w-full"
                :placeholder="$t('forms.show.publish_dialog.code_placeholder')"
                :disabled="isBusy"
                data-testid="draft-publish-code-input"
                @keyup.enter="submitCode"
              />
            </UFormField>
            <UButton
              color="primary"
              block
              icon="i-heroicons-check-badge"
              :loading="isConfirming"
              :disabled="isBusy || !code"
              :label="$t('forms.show.publish_dialog.code_submit')"
              data-testid="draft-publish-code-submit"
              @click="submitCode"
            />
          </div>

          <UAlert
            v-if="notice"
            :color="notice.color"
            variant="subtle"
            :icon="notice.icon"
            :title="notice.title"
            :description="notice.description"
            data-testid="draft-publish-verification-notice"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-heroicons-paper-airplane"
            :loading="isResending"
            :disabled="isBusy"
            :label="$t('forms.show.publish_dialog.resend_verification')"
            data-testid="draft-publish-resend"
            @click="resend"
          />
        </template>

        <UAlert
          v-else-if="dialogState === 'plan_limit'"
          color="warning"
          variant="subtle"
          icon="i-heroicons-arrow-trending-up"
          :title="isFieldCap ? $t('forms.show.publish_dialog.field_cap_step_title') : $t('forms.show.publish_dialog.plan_limit_step_title')"
          :description="planLimitStepDescription"
        />

        <UAlert
          v-else-if="dialogState === 'error'"
          color="error"
          variant="subtle"
          icon="i-heroicons-exclamation-triangle"
          :title="$t('forms.show.publish_dialog.error_step_title')"
          :description="publishError"
          data-testid="draft-publish-error"
        />

        <UAlert
          v-else-if="dialogState === 'success'"
          color="success"
          variant="subtle"
          icon="i-heroicons-check-circle"
          :title="$t('forms.show.publish_dialog.success_step_title')"
          :description="$t('forms.show.publish_dialog.success_step_description')"
          data-testid="draft-publish-success"
        />
        <UAlert
          v-if="dialogState === 'success' && shareCopyNotice"
          :color="shareCopyNotice.color"
          variant="subtle"
          :icon="shareCopyNotice.icon"
          :title="shareCopyNotice.title"
          :description="shareCopyNotice.description"
          data-testid="draft-publish-copy-notice"
        />
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <template v-if="dialogState === 'confirm'">
          <UButton
            color="neutral"
            variant="outline"
            :disabled="isBusy"
            :label="$t('common.cancel')"
            @click="open = false"
          />
          <UButton
            color="primary"
            icon="i-heroicons-rocket-launch"
            :loading="isPublishing"
            :disabled="isBusy"
            :label="$t('forms.show.publish_dialog.publish')"
            data-testid="draft-publish-confirm"
            @click="publishForm"
          />
        </template>

        <template v-else-if="dialogState === 'verification'">
          <UButton
            color="neutral"
            variant="outline"
            :disabled="isBusy"
            :label="$t('common.close')"
            @click="open = false"
          />
          <!-- Secondary, not primary. Entering the code is the action this
               step is asking for, and it already has the one primary button;
               a second filled button beside it makes the author choose between
               two calls to action instead of doing the obvious thing. This one
               only exists for the author who verified via the link in another
               tab, which is the rarer path now. -->
          <UButton
            color="neutral"
            variant="subtle"
            icon="i-heroicons-check-badge"
            :loading="isPublishing"
            :disabled="isBusy"
            :label="$t('forms.show.publish_dialog.verification_retry')"
            data-testid="draft-publish-verification-retry"
            @click="publishForm"
          />
        </template>

        <template v-else-if="dialogState === 'plan_limit'">
          <UButton
            v-if="isFieldCap"
            color="neutral"
            variant="outline"
            icon="i-heroicons-pencil-square"
            :label="$t('forms.show.publish_dialog.field_cap_edit')"
            data-testid="draft-publish-edit-form"
            @click="goToEditor"
          />
          <UButton
            v-else
            color="neutral"
            variant="outline"
            icon="i-heroicons-document-text"
            :label="$t('forms.show.publish_dialog.manage_published_forms')"
            data-testid="draft-publish-manage-forms"
            @click="goToPublishedForms"
          />
          <UButton
            color="primary"
            icon="i-heroicons-arrow-up-circle"
            :label="$t('forms.show.publish_dialog.view_plans')"
            data-testid="draft-publish-view-plans"
            @click="viewPlanOptions"
          />
        </template>

        <template v-else-if="dialogState === 'error'">
          <UButton
            color="neutral"
            variant="outline"
            :disabled="isBusy"
            :label="$t('common.close')"
            @click="open = false"
          />
          <UButton
            v-if="!revisionFailure"
            color="primary"
            icon="i-heroicons-arrow-path"
            :loading="isPublishing"
            :disabled="isBusy"
            :label="$t('forms.show.publish_dialog.retry')"
            data-testid="draft-publish-retry"
            @click="publishForm"
          />
          <UButton
            v-else
            color="primary"
            icon="i-heroicons-arrow-top-right-on-square"
            :label="$t('editor.save_errors.review_latest')"
            data-testid="draft-publish-review-latest"
            @click="reviewLatest"
          />
        </template>

        <template v-else-if="dialogState === 'success'">
          <UButton
            color="neutral"
            variant="outline"
            :label="$t('forms.show.publish_dialog.done')"
            @click="open = false"
          />
          <UButton
            v-if="publicUrl && intent === 'open'"
            color="primary"
            icon="i-heroicons-arrow-top-right-on-square"
            target="_blank"
            :to="publicUrl"
            :label="$t('forms.show.publish_dialog.open_form')"
            data-testid="draft-publish-open-form"
          />
          <UButton
            v-else-if="publicUrl"
            color="primary"
            icon="i-heroicons-clipboard-document"
            :label="$t('forms.show.publish_dialog.copy_link')"
            data-testid="draft-publish-copy-link"
            @click="copyPublicLink"
          />
        </template>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { hasFormDefinitionRevision, snapshotFormDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'
import {
  extractEmailVerificationPayload,
} from "~/composables/useEmailVerificationRequired"
import {
  extractVerificationErrorMessage,
  useEmailCodeVerification,
} from "~/composables/useEmailCodeVerification"
import {
  extractPlanLimitPayload,
  openPlanLimitUpgrade,
} from "~/composables/usePlanLimitUpgrade"
import { formPlanWorkspace } from '~/lib/plan/feature-gates.js'
import { useSignedAllowanceConsequence, useSignedPublishGuard } from '~/composables/useSignedAllowance'

const props = defineProps({
  form: { type: Object, required: true },
  intent: {
    type: String,
    default: 'open',
    validator: (value) => ['open', 'share'].includes(value),
  },
})

const emit = defineEmits(['published'])
const open = defineModel('open', { type: Boolean, default: false })
const { t } = useI18n()
const { data: user } = useAuth().user()
const { current: currentWorkspace, workspaces } = useCurrentWorkspace()
// A signature form asks about the account's signed documents first, as every
// other publish does; "publish anyway" always publishes.
const { confirmPublish: confirmSignedPublish } = useSignedPublishGuard()
const { notePublished: noteSignedPublish } = useSignedAllowanceConsequence()

const dialogState = ref('confirm')
const publishError = ref('')
const planLimitPayload = ref(null)
const publishedForm = ref(null)
const shareCopyNotice = ref(null)
const reviewedForm = ref(null)
const revisionFailure = ref(null)
const submitting = ref(false)
const isCurrent = (target) => target && reviewedForm.value === target && open.value && props.form.id === target.id

// --- Verify by code ---------------------------------------------------------
// A code the author retypes here, rather than a link that sends them away. The
// link still arrives and still works; this is the path that keeps them on the
// page they are already on, which is the whole point of the change.
const { code, codeError, notice, isConfirming, isResending, reset: resetVerification, requestCode, confirm, resend } = useEmailCodeVerification()
const userEmail = computed(() => user.value?.email || '')

const { togglePublish } = useForms()
const publishMutation = togglePublish({ handleGateErrors: false })
const isPublishing = computed(() => submitting.value || publishMutation.isPending.value)
// The code request is deliberately absent: it fires automatically when this
// step opens, and letting a background call disable the buttons would leave the
// author staring at a dead dialog on a slow network.
const isBusy = computed(() => isPublishing.value || isResending.value || isConfirming.value)
const publicUrl = computed(() => publishedForm.value?.share_url || props.form.share_url || '')

// The publish can be refused for two different quotas: how many forms are
// public, or how many questions this one has. They have different ways out,
// so they get different words.
const isFieldCap = computed(() => planLimitPayload.value?.code === 'fields_per_form')
const fieldCapExcess = computed(() => Math.max(
  0,
  Number(planLimitPayload.value?.current ?? 0) - Number(planLimitPayload.value?.limit ?? 0),
))
const planLimitStepDescription = computed(() => (isFieldCap.value
  ? t('forms.show.publish_dialog.field_cap_step_description', { count: fieldCapExcess.value }, fieldCapExcess.value)
  : t('forms.show.publish_dialog.plan_limit_step_description')))

const dialogTitle = computed(() => {
  if (dialogState.value === 'plan_limit' && isFieldCap.value) {
    return t('forms.show.publish_dialog.field_cap_title', { limit: planLimitPayload.value?.limit ?? '' })
  }
  const keyByState = {
    confirm: 'title',
    verification: 'verification_title',
    plan_limit: 'plan_limit_title',
    error: 'error_title',
    success: 'success_title',
  }
  return t(`forms.show.publish_dialog.${keyByState[dialogState.value]}`)
})

const dialogDescription = computed(() => {
  // The verification step is the one case that needs a parameter: the author
  // has to be told *which* address the code went to, and the modal description
  // is the right place for it — carrying it in a separate alert above the input
  // just puts prose between the ask and the box they must type in.
  if (dialogState.value === 'verification') {
    return t('forms.show.publish_dialog.verification_description', { email: userEmail.value })
  }
  if (dialogState.value === 'plan_limit' && isFieldCap.value) {
    return t('forms.show.publish_dialog.field_cap_description', { count: planLimitPayload.value?.current ?? '' })
  }

  const keyByState = {
    confirm: 'description',
    plan_limit: 'plan_limit_description',
    error: 'error_description',
    success: 'success_description',
  }
  return t(`forms.show.publish_dialog.${keyByState[dialogState.value]}`)
})

function resetDialog() {
  dialogState.value = user.value && !user.value.email_verified_at
    ? 'verification'
    : 'confirm'
  publishError.value = ''
  planLimitPayload.value = null
  publishedForm.value = null
  shareCopyNotice.value = null
  resetVerification()
  revisionFailure.value = null

  if (dialogState.value === 'verification') requestCode()
}

// A code is requested on every entry to the step rather than from a watcher
// on `dialogState`, because a watcher only fires on *change*: reopening the
// dialog after the previous code had expired would leave the step already on
// `verification`, fire nothing, and hand the author a stale code with no clue
// why it is rejected.
watch(open, (isOpen) => {
  reviewedForm.value = isOpen ? snapshotFormDefinition(props.form, ['workspace_id', 'slug', 'share_url']) : null
  if (isOpen) resetDialog()
}, { immediate: true, flush: 'sync' })
watch(() => props.form.id, () => {
  reviewedForm.value = null
  open.value = false
}, { flush: 'sync' })
onBeforeUnmount(() => { reviewedForm.value = null })

function reviewLatest() {
  if (!reviewedForm.value) return
  const latest = useRouter().resolve({ name: 'forms-slug-edit', params: { slug: reviewedForm.value.slug ?? reviewedForm.value.id } })
  window.open(latest.href, '_blank', 'noopener,noreferrer')
}

function submitCode() {
  if (!code.value || isBusy.value) return
  const target = reviewedForm.value
  if (!isCurrent(target)) return

  confirm().then((verified) => {
    if (!verified || !isCurrent(target)) return
    dialogState.value = 'confirm'
    publishForm()
  })
}

watch(
  () => user.value?.email_verified_at,
  (verifiedAt) => {
    if (open.value && verifiedAt && dialogState.value === 'verification') {
      dialogState.value = 'confirm'
      notice.value = null
    }
  },
)

function publishForm() {
  const target = reviewedForm.value
  if (isPublishing.value || revisionFailure.value || !isCurrent(target)) return
  submitting.value = true
  publishError.value = ''
  notice.value = null

  // Busy while the signed-document question is open, so a second click
  // cannot ask twice; anything but "publish anyway" leaves the draft here.
  confirmSignedPublish({
    form: props.form,
    workspace: formPlanWorkspace(props.form, currentWorkspace.value, workspaces?.value || []),
    surface: 'form_page_dialog',
  }).then((decision) => {
    if (decision !== 'publish' || !isCurrent(target)) return null
    return publishMutation.mutateAsync({
      id: target.id,
      expectedRevision: target.definition_revision,
      visibility: 'public',
    }).then((updatedForm) => {
      if (!isCurrent(target)) return
      if (!hasFormDefinitionRevision(target.id, updatedForm) || updatedForm.id !== target.id
        || updatedForm.definition_revision < target.definition_revision) {
        throw new Error('invalid_save_response')
      }
      if (updatedForm.signedAllowance) noteSignedPublish(updatedForm.id)
      publishedForm.value = updatedForm
      dialogState.value = 'success'
      emit('published', updatedForm)
    }).catch((error) => {
      if (!isCurrent(target)) return
      if (isFormRevisionFailure(error) || error?.message === 'invalid_save_response') {
        revisionFailure.value = isFormRevisionFailure(error) ? 'conflict' : 'unconfirmed'
        publishError.value = t(`editor.save_errors.failure_${revisionFailure.value}`)
        dialogState.value = 'error'
        return
      }
      if (extractEmailVerificationPayload(error)) {
        dialogState.value = 'verification'
        // Reached when the server refuses a publish the client thought was
        // allowed — a stale cached user, or a second tab. The author is now
        // looking at the code step, so a code has to be on its way.
        requestCode()
        return
      }

      const limitPayload = extractPlanLimitPayload(error)
      if (limitPayload) {
        planLimitPayload.value = limitPayload
        dialogState.value = 'plan_limit'
        return
      }

      publishError.value = extractVerificationErrorMessage(
        error,
        t('forms.show.publish_dialog.error_fallback'),
      )
      dialogState.value = 'error'
    })
  }).finally(() => {
    submitting.value = false
  })
}

function viewPlanOptions() {
  const payload = planLimitPayload.value
  open.value = false
  if (payload) openPlanLimitUpgrade(payload)
}

function goToEditor() {
  open.value = false
  navigateTo({ name: 'forms-slug-edit', params: { slug: props.form.slug ?? props.form.id } })
}

function goToPublishedForms() {
  open.value = false
  navigateTo({ name: 'home' })
}

function copyPublicLink() {
  shareCopyNotice.value = null
  if (!publicUrl.value || !navigator.clipboard?.writeText) {
    shareCopyNotice.value = {
      color: 'error',
      icon: 'i-heroicons-exclamation-triangle',
      title: t('forms.show.publish_dialog.copy_error_title'),
      description: t('forms.show.publish_dialog.copy_error_description'),
    }
    return
  }

  navigator.clipboard.writeText(publicUrl.value).then(() => {
    shareCopyNotice.value = {
      color: 'success',
      icon: 'i-heroicons-check-circle',
      title: t('forms.show.publish_dialog.link_copied_title'),
      description: t('forms.show.publish_dialog.link_copied_description'),
    }
  }).catch(() => {
    shareCopyNotice.value = {
      color: 'error',
      icon: 'i-heroicons-exclamation-triangle',
      title: t('forms.show.publish_dialog.copy_error_title'),
      description: t('forms.show.publish_dialog.copy_error_description'),
    }
  })
}
</script>

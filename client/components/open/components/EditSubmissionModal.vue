<template>
  <UModal
    v-model:open="isModalOpen"
    :title="$t('forms.edit_submission_modal.title')"
    :close="false"
    :ui="{ content: 'sm:max-w-2xl', body: 'p-0!' }"
  >
    <template #actions>
      <UButton
        v-if="props.form?.editable_submissions || !canShareEditLink"
        variant="outline"
        :color="copySuccess ? 'success' : 'primary'"
        :icon="copySuccess ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
        :aria-label="copySuccess ? $t('forms.edit_submission_modal.copied') : $t('forms.edit_submission_modal.copy_link')"
        @click.prevent="copyToClipboard"
      >
        <span class="hidden md:inline">{{ copySuccess ? $t('forms.edit_submission_modal.copied') : $t('forms.edit_submission_modal.copy_link') }}</span>
        <ProTag
          feature="editable_submissions"
          :allowed="canShareEditLink"
          :workspace="planWorkspace"
          :interactive="false"
        />
      </UButton>
    </template>
    <template #body>
      <div ref="bodyRef">
      <UAlert
        v-if="saveIssue"
        class="mb-4"
        color="warning"
        variant="soft"
        :description="$t(`forms.response_revision.${saveIssue}`)"
      >
        <template #actions>
          <UButton
            :loading="loadingLatest"
            :disabled="updateSubmissionMutation.isPending.value"
            :label="$t('forms.response_revision.review_latest')"
            @click="reviewLatest"
          />
          <UButton
            v-if="latest"
            variant="outline"
            :label="$t('forms.response_revision.use_latest')"
            @click="useLatest"
          />
        </template>
      </UAlert>
      <OpenForm
        v-if="form"
        :form-manager="formManager"
        @submit="updateForm"
      >
        <template #submit-btn="{ loading }">
          <UButton
            class="mt-2"
            :loading="updateSubmissionMutation.isPending.value || loading"
            :disabled="!!saveIssue || !baseVersion"
            @click.prevent="updateForm"
            :label="$t('forms.edit_submission_modal.submit')"
          />
        </template>
      </OpenForm>
      </div>
    </template>
  </UModal>
  <ViewSubmissionModal
    v-if="latest"
    :show="showLatest"
    :form="latest.form"
    :data="[latest.row]"
    :submission-id="latest.row.id"
    :can-manage="false"
    @close="showLatest = false"
  />
</template>

<script setup>
import OpenForm from "../forms/OpenForm.vue"
import { FormMode } from "~/lib/forms/FormModeStrategy.js"
import { useFormManager } from '~/lib/forms/composables/useFormManager'
import { useFormSubmissions } from "~/composables/query/forms/useFormSubmissions"
import { useFormValidationToast } from '~/composables/forms/useFormValidationToast'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { formsApi } from '~/api/forms'
import cloneDeep from '~/lib/cloneDeep.js'
import { toSubmissionRow } from '~/lib/forms/submission-row.js'
import { reviewedOwnerSubmission, submissionFailureKind } from '~/lib/forms/submission-revision.js'
import ViewSubmissionModal from './ViewSubmissionModal.vue'

const props = defineProps({
  show: { type: Boolean, required: true },
  form: { type: Object, required: true },
  submission: { type: Object },
})
const { current: workspace } = useCurrentWorkspace()
const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
const { isAllowed: canShareEditLink, guard: guardEditLink } = usePlanFeatureGate('editable_submissions', {
  workspace: planWorkspace,
})

// Modal state
const isModalOpen = computed({
  get() {
    return props.show
  },
  set(value) {
    if (!value) {
      emit("close")
    }
  }
})

// Set up form manager with proper mode
const validationToast = useFormValidationToast()
let formManager = null
const setupFormManager = () => {
  if (!props.form) return null
  
  formManager = useFormManager(props.form, FormMode.EDIT, { validationToast })
  formManager.uploadSubmissionId = computed(() => props.submission?.id ?? null)
  
  return formManager
}

// Initialize form manager
formManager = setupFormManager()
const baseVersion = shallowRef(null)
const saveIssue = ref(null)
const latest = shallowRef(null)
const showLatest = ref(false)
const loadingLatest = ref(false)
let editGeneration = 0

const initializeEditor = (form, row) => {
  baseVersion.value = reviewedOwnerSubmission(form, row)
  formManager.config.value = cloneDeep(form)
  return formManager.initialize({
    skipPendingSubmission: true,
    skipUrlParams: true,
    defaultData: cloneDeep(row),
  })
}

watch(() => props.show, (newShow) => {
  const generation = ++editGeneration
  if (newShow) {
    nextTick(() => {
      if (generation !== editGeneration || !props.show) return
      saveIssue.value = null
      latest.value = null
      baseVersion.value = null
      Promise.resolve().then(() => initializeEditor(props.form, props.submission))
        .catch(error => {
          if (generation === editGeneration) saveIssue.value = submissionFailureKind(error)
        })
    })
  }
}, { immediate: true })

// Use form submissions composable for update
const { updateSubmission } = useFormSubmissions()
const updateSubmissionMutation = updateSubmission()

import { focusFirstInvalidField } from "~/lib/forms/focusFirstInvalidField.js"
import { isConnectionFailure, readableServerMessage } from "~/lib/server-message.js"

const emit = defineEmits(["close"])
const alert = useAlert()
const { t, locale } = useI18n()

const bodyRef = ref(null)

watch(() => props.show, (show) => {
  if (!show) validationToast.clear()
})
watch([() => props.form?.id, () => props.submission?.id], () => {
  editGeneration++
  latest.value = null
  showLatest.value = false
  validationToast.clear()
  if (props.show && baseVersion.value) saveIssue.value = 'conflict'
})

const updateForm = () => {
  if (saveIssue.value || !baseVersion.value || formManager.state.isProcessing
    || formManager.state.isUploading || updateSubmissionMutation.isPending.value) return
  const version = baseVersion.value
  const generation = editGeneration

  // Whatever was wrong last time may have been fixed; leaving the old errors
  // up would mark corrected fields red while the real one goes unmarked.
  formManager.form.errors.clear()
  validationToast.clear()

  updateSubmissionMutation.mutateAsync({
    formId: version.formId,
    submissionId: version.submissionId,
    data: formManager.form.data(),
    version,
  }).then((res) => {
    if (generation !== editGeneration || !props.show
      || props.form.id !== version.formId || props.submission.id !== version.submissionId) return
    alert.success(res.message)
    emit("close")
  }).catch((error) => {
    if (generation !== editGeneration) return
    const failure = submissionFailureKind(error)
    if (failure !== 'rejected') {
      saveIssue.value = failure
      return
    }

    // This save goes through a mutation rather than the form object, so nothing
    // was putting the server's answer back onto the fields: every error arrived
    // as a toast listing messages, while the inputs themselves stayed clean.
    // On a long form in a scrolling modal that is a list of complaints with no
    // way to find what they refer to.
    if (error?.data?.errors) {
      formManager.form.errors.set(error.data.errors)
    }

    if (error?.data) {
      validationToast.show(error.data)
    } else if (isConnectionFailure(error)) {
      // Without this the save just... did nothing. No toast, no field marked,
      // no closed modal -- the owner taps save, watches the spinner stop, and
      // has no way to know their edit never left the browser.
      alert.error(t('forms.connection_error'))
    } else {
      alert.error(readableServerMessage(error, { locale: locale.value }) ?? t('forms.submission_error'))
    }

    nextTick(() => focusFirstInvalidField({ root: bodyRef.value ?? document }))
  })
}

const reviewLatest = () => {
  if (loadingLatest.value || updateSubmissionMutation.isPending.value) return
  const target = { formId: props.form.id, submissionId: props.submission.id }
  const generation = editGeneration
  loadingLatest.value = true
  formsApi.getById(target.formId).then(form => formsApi.submissions.fetch(target.formId, target.submissionId)
    .then(response => ({ form, row: toSubmissionRow(response.data) })))
    .then(candidate => {
      reviewedOwnerSubmission(candidate.form, candidate.row)
      if (generation !== editGeneration || !props.show) return
      latest.value = candidate
      showLatest.value = true
    }).catch(error => {
      if (generation === editGeneration) {
        alert.error(readableServerMessage(error) ?? t('forms.response_revision.conflict'))
      }
    }).finally(() => { loadingLatest.value = false })
}

const useLatest = () => {
  if (!latest.value || updateSubmissionMutation.isPending.value) return
  const candidate = latest.value
  const generation = editGeneration
  alert.confirm(t('forms.response_revision.discard_confirm'), () => {
    if (generation !== editGeneration || !props.show) return
    initializeEditor(candidate.form, candidate.row).then(() => {
      editGeneration++
      saveIssue.value = null
      latest.value = null
      showLatest.value = false
    }).catch(error => { saveIssue.value = submissionFailureKind(error) })
  })
}

const copySuccess = ref(false)
const { copy } = useClipboard()
const copyToClipboard = () => {
  if (!guardEditLink()) return
  if (import.meta.server) return

  const url = props.form.share_url + "?submission_id=" + props.submission.submission_id
  copy(url)
  
  // Show success state
  copySuccess.value = true
  
  // Reset after 2 seconds
  setTimeout(() => {
    copySuccess.value = false
  }, 2000)
}
</script>

<template>
  <div class="flex items-center justify-center gap-0.5 max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11">
    <UTooltip
      :text="$t('forms.submissions.actions.view')"
      arrow
    >
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        icon="i-heroicons-eye"
        :aria-label="$t('forms.submissions.actions.view')"
        :disabled="disabled"
        data-testid="submission-view-button"
        @click.stop="onViewClick"
      />
    </UTooltip>

    <UButton
      size="xs"
      color="neutral"
      variant="ghost"
      icon="i-lucide-download"
      :label="$t('forms.submissions.actions.export')"
      :disabled="disabled"
      data-testid="submission-export-button"
      @click.stop="onExportClick"
    />

    <UDropdownMenu
      v-if="canModify"
      :items="menuItems"
      :content="{ align: 'end' }"
    >
      <UButton
        size="xs"
        color="neutral"
        variant="ghost"
        icon="i-heroicons-ellipsis-horizontal"
        :aria-label="$t('forms.submissions.actions.more')"
        :disabled="disabled"
        data-testid="submission-more-button"
        @click.stop
      />
    </UDropdownMenu>
  </div>
</template>

<script setup>
import { useFormSubmissions } from "~/composables/query/forms/useFormSubmissions"
import { readableServerMessage } from '~/lib/server-message.js'
import { reviewedOwnerSubmission, SubmissionVersionError } from '~/lib/forms/submission-revision.js'

const props = defineProps({
  form: {
    type: Object,
    required: true,
  },
  submissionId: {
    type: Number,
    required: true,
  },
  data: {
    type: Array,
    default: () => [],
  },
  /**
   * Read-only workspaces still get view and export, but never edit or delete.
   */
  canModify: {
    type: Boolean,
    default: true,
  },
  disabled: { type: Boolean, default: false },
})

// The view / edit modals are owned by the parent table so the page mounts one
// of each instead of one per row (each carries its own form manager).
const emit = defineEmits(["view", "edit", "export"])

const alert = useAlert()
const { t } = useI18n()
const { logEvent } = useAmplitude()

// Use form submissions composable for cache management
const { deleteSubmission } = useFormSubmissions()
const deleteSubmissionMutation = deleteSubmission()

const submission = computed(() => props.data.find(s => s.id === props.submissionId))

const onViewClick = () => {
  logEvent('view_record_click', {})
  emit('view', submission.value)
}

const onEditClick = () => {
  logEvent('edit_record_click', {})
  emit('edit', submission.value)
}

const onExportClick = () => {
  logEvent('export_record_click', {})
  emit('export', submission.value)
}

const deleteRecord = (deletion) => {
  deleteSubmissionMutation.mutateAsync(deletion).then((data) => {
    if (data.type === "success") {
      alert.success(data.message)
    } else {
      alert.error(t('forms.submissions.delete_failed'))
    }
  }).catch((error) => {
    alert.error(readableServerMessage(error) || t('forms.submissions.delete_failed'))
  })
}

const onDeleteClick = () => {
  logEvent('delete_record_click', {})
  try {
    const version = reviewedOwnerSubmission(props.form, submission.value)
    const deletion = { formId: version.formId, submissionId: version.submissionId, version }
    alert.confirm(t('forms.submissions.delete_confirm'), () => deleteRecord(deletion))
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    alert.error(t('forms.response_revision.conflict'))
  }
}

// View and export are the two read-safe actions and get their own buttons above.
// The overflow menu carries only what isn't already on screen — the mutating
// actions — so the row doesn't offer the same thing twice.
const menuItems = computed(() => [
  [
    {
      label: t('forms.submissions.actions.edit'),
      icon: 'i-heroicons-pencil-square',
      onSelect: onEditClick,
    },
  ],
  [
    {
      label: t('forms.submissions.actions.delete'),
      icon: 'i-heroicons-trash',
      color: 'error',
      onSelect: onDeleteClick,
    },
  ],
])
</script>

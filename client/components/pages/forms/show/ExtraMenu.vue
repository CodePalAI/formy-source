<template>
  <div v-if="form">
    <UDropdownMenu
      class="z-50"
      arrow
      :items="items"
      :content="content"
      :modal="false"
      :portal="portal"
    >
      <slot :loading="isMutating">
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-ellipsis-horizontal"
        size="md"
        :aria-label="$t('dashboard.form_card.menu_aria', { title: form.title })"
        :loading="isMutating"
      />
      </slot>
    </UDropdownMenu>

    <RenameFormModal
      v-if="isMainPage && showRenameModal"
      v-model="showRenameModal"
      :form="form"
      :loading="renameMutation.isPending.value"
      :error-message="renameError"
      @submit="renameForm"
    />

    <!-- Delete Form Modal -->
    <UModal
      v-model:open="showDeleteFormModal"
      :ui="{ content: 'sm:max-w-sm' }"
      :title="$t('dashboard.form_card.delete_modal.title')"
    >
      <template #body>
        <p>
          {{ $t('dashboard.form_card.delete_modal.body') }}
        </p>
      </template>

      <template #footer>
        <div class="flex justify-between gap-3 w-full">
          <UButton
            color="neutral"
            variant="outline"
            :disabled="deleteFormMutation.isPending.value"
            @click="showDeleteFormModal = false"
            :label="$t('dashboard.form_card.delete_modal.cancel')"
          />
          <UButton
            color="error"
            :loading="deleteFormMutation.isPending.value"
            @click="deleteForm"
            :label="$t('dashboard.form_card.delete_modal.confirm')"
          />
        </div>
      </template>
    </UModal>
    <form-template-modal
      v-if="!isMainPage && user && hasLoadedTemplateModal"
      :form="form"
      :show="showFormTemplateModal"
      @close="showFormTemplateModal = false"
    />
    <form-workspace-modal
      v-if="user && hasLoadedWorkspaceModal"
      :form="form"
      :show="showFormWorkspaceModal"
      @close="showFormWorkspaceModal = false"
    />
  </div>
</template>

<script setup>
import { ref, computed, defineAsyncComponent } from "vue"
import { showDraftPublishWarning } from "~/composables/useEmailVerificationRequired"
import { integrationNameList } from "~/lib/integrations/records"
import { readableServerMessage } from '~/lib/server-message.js'
import { snapshotFormDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'
import { formPlanWorkspace } from '~/lib/plan/feature-gates.js'
import { useSignedAllowanceConsequence, useSignedAllowanceToasts, useSignedPublishGuard } from '~/composables/useSignedAllowance'
const RenameFormModal = defineAsyncComponent(
  () => import('~/components/dashboard/mvp/RenameFormModal.vue')
)

const FormTemplateModal = defineAsyncComponent(
  () => import("../../../open/forms/components/templates/FormTemplateModal.vue")
)
const FormWorkspaceModal = defineAsyncComponent(
  () => import("../../../open/forms/components/FormWorkspaceModal.vue")
)

const router = useRouter()
const { t } = useI18n()

const props = defineProps({
  form: { type: Object, required: true },
  isMainPage: { type: Boolean, required: false, default: false },
  content: { 
    type: Object, 
    required: false, 
    default: () => ({side: 'bottom', align: 'end'}) 
  },
  portal: { type: [Boolean, String, Object], required: false, default: false }
})

const emit = defineEmits(['draft-action'])
const { data: user } = useAuth().user()
const { current: workspace, workspaces } = useCurrentWorkspace()
const config = useRuntimeConfig()
// Reactive read of the BE-published `mvp_mode` flag so toggling the flag at
// runtime (e.g. admin panel / `invalidateFlags()`) updates the menu without
// remount. Falls back to the build-time runtimeConfig snapshot when the BE
// payload hasn't loaded yet (SSR boot, offline).
const mvpFlagRef = useFeatureFlagRef('mvp_mode', null)
const isMvpMode = computed(() => {
  if (mvpFlagRef.value !== null) return !!mvpFlagRef.value
  return String(config.public.mvpMode || 'false').toLowerCase() === 'true'
})

const { remove, duplicate, rename, togglePublish } = useForms()

const showDeleteFormModal = ref(false)
const deletionTarget = ref(null)
const deleting = ref(false)
watch(showDeleteFormModal, (shown) => {
  deletionTarget.value = shown ? snapshotFormDefinition(props.form, ['workspace_id', 'slug', 'title']) : null
}, { flush: 'sync' })
const showRenameModal = ref(false)
const renameError = ref('')
const showFormTemplateModal = ref(false)
const showFormWorkspaceModal = ref(false)
const hasLoadedTemplateModal = ref(false)
const hasLoadedWorkspaceModal = ref(false)
watch(() => props.form.id, () => {
  showDeleteFormModal.value = false
  showRenameModal.value = false
  showFormWorkspaceModal.value = false
  showFormTemplateModal.value = false
}, { flush: 'sync' })
onBeforeUnmount(() => { deletionTarget.value = null })
const isCurrentDeletion = (target) => showDeleteFormModal.value && deletionTarget.value === target && props.form.id === target.id

const deleteFormMutation = remove()
const duplicateFormMutation = duplicate()
const renameMutation = rename()
const formWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value, workspaces?.value || []))
const signedSurface = computed(() => (props.isMainPage ? 'dashboard_card_menu' : 'form_menu'))
const { confirmPublish } = useSignedPublishGuard()
const { announce: announceSignedAllowance } = useSignedAllowanceToasts()
const { notePublished } = useSignedAllowanceConsequence()
const visibilityMutation = togglePublish({
  onSuccess: (form) => {
    // A signature form went live: the toast also says what the account's
    // signed documents allow, and what comes next when they run low.
    if (form.visibility === 'public' && form.signedAllowance) {
      notePublished(form.id)
      announceSignedAllowance({
        payload: form.signedAllowance,
        workspace: formWorkspace.value,
        surface: signedSurface.value,
        successTitle: t('dashboard.toasts.published'),
      })
      return
    }
    useAlert().success(t(form.visibility === 'public' ? 'dashboard.toasts.published' : 'dashboard.toasts.unpublished'))
  },
  onError: (error) => useAlert().error(readableServerMessage(error) || t('dashboard.toasts.error_publish_toggle')),
})
// Publishing a signature form while its balance is low or spent asks first;
// unpublishing never does.
function toggleVisibility() {
  const target = props.form
  const publish = target.visibility !== 'public'
  const run = () => visibilityMutation.mutate({
    id: target.id,
    expectedRevision: target.definition_revision,
    visibility: publish ? 'public' : 'draft',
    workspaceId: target.workspace_id,
  })
  if (!publish) return run()
  return confirmPublish({ form: target, workspace: formWorkspace.value, surface: signedSurface.value })
    .then((decision) => {
      if (decision === 'publish' && props.form.id === target.id) run()
    })
}
// A dashboard card offers "publish" in place of "copy link" on a draft; it
// runs this menu's flow so both ask the same questions and report alike.
function publishDraft() {
  if (props.form.visibility !== 'draft' || visibilityMutation.isPending.value) return
  return toggleVisibility()
}
defineExpose({
  publishDraft,
  publishing: computed(() => visibilityMutation.isPending.value),
})
const isMutating = computed(() =>
  deleteFormMutation.isPending.value || duplicateFormMutation.isPending.value ||
  renameMutation.isPending.value || visibilityMutation.isPending.value
)
const { emitFormDeleted } = useEditorEmbedBridge()

const items = computed(() => {
  return [
    [
      ...props.isMainPage ? [{
        label: t('dashboard.form_card.menu.view_live'),
        icon: 'i-heroicons-arrow-top-right-on-square',
        onClick: () => {
          if (props.isMainPage && props.form.visibility === 'draft') {
            showDraftFormWarningNotification()
          } else if (props.form.share_url) {
            window.open(props.form.share_url, '_blank', 'noopener,noreferrer')
          } else {
            useAlert().error(t('dashboard.form_row.toasts.share_link_missing'))
          }
        }
      }] : [],
      {
        label: t('dashboard.form_card.menu.share'),
        icon: 'i-heroicons-clipboard-document-check-20-solid',
        onClick: copyLink
      }
    ],
    ...workspace.value?.is_readonly ? [] : [
      [
        ...props.isMainPage ? [{
        label: t('dashboard.form_card.menu.edit'),
        icon: 'i-heroicons-pencil-square-20-solid',
        to: { name: 'forms-slug-edit', params: { slug: props.form.slug } }
      }, {
        label: t('dashboard.form_card.menu.rename'),
        icon: 'i-heroicons-pencil',
        onClick: () => {
          renameError.value = ''
          showRenameModal.value = true
        }
      }, {
        label: t(props.form.visibility === 'public' ? 'dashboard.form_row.actions.unpublish' : 'dashboard.form_row.actions.publish'),
        icon: props.form.visibility === 'public' ? 'i-heroicons-eye-slash' : 'i-heroicons-globe-alt',
        onClick: () => toggleVisibility()
      }] : [],
      {
        label: t('dashboard.form_card.menu.duplicate'),
        icon: 'i-heroicons-document-duplicate-20-solid',
        onClick: duplicateForm
        
      }], 
    [
      ...((!props.isMainPage && !isMvpMode.value) ? [{
        label: t('dashboard.form_card.menu.create_template'),
        icon: 'i-heroicons-document-plus-20-solid',
        onClick: () => {
          hasLoadedTemplateModal.value = true
          showFormTemplateModal.value = true
        }
      }] : []),
      {
        label: t('dashboard.form_card.menu.switch_workspace'),
        icon: 'i-heroicons-building-office-2-20-solid',
        onClick: () => {
          hasLoadedWorkspaceModal.value = true
          showFormWorkspaceModal.value = true
        }
      },
    ],[
      {
        label: t('dashboard.form_card.menu.trash'),
        icon: 'i-heroicons-trash-20-solid',
        onClick: () => {
          showDeleteFormModal.value = true
        },
        class: 'text-red-800 hover:bg-red-50 hover:text-red-600 group',
        iconClass: 'text-red-900 group-hover:text-red-800'
      }
      ]
    ]
  ].filter((group) => group.length > 0)
    .map(group => group.map(item => ({ ...item, disabled: isMutating.value })))
})

function renameForm(payload) {
  if (renameMutation.isPending.value) return
  renameError.value = ''
  renameMutation.mutate({ ...payload, workspaceId: props.form.workspace_id }, {
    onSuccess: () => {
      showRenameModal.value = false
      useAlert().success(t('dashboard.toasts.renamed'))
    },
    onError: (error) => {
      renameError.value = error?.data?.errors?.title?.[0] || readableServerMessage(error) || t('dashboard.toasts.error_rename')
    },
  })
}

const copyLink = () => {
  if (props.form.visibility === 'draft') {
    if (!props.isMainPage) {
      emit('draft-action', 'share')
      return
    }
    showDraftFormWarningNotification()
    return
  }
  if (!props.form.share_url) {
    useAlert().error(t('dashboard.form_row.toasts.share_link_missing'))
    return
  }
  if (!navigator.clipboard?.writeText) {
    useAlert().error(t('dashboard.form_card.copy_error'))
    return
  }
  navigator.clipboard.writeText(props.form.share_url)
    .then(() => useAlert().success(t('dashboard.form_card.copied_toast')))
    .catch(() => useAlert().error(t('dashboard.form_card.copy_error')))
}

const duplicateForm = () => {
  duplicateFormMutation.mutateAsync({ id: props.form.id, expectedRevision: props.form.definition_revision }).then((data) => {
    router.push({
      name: "forms-slug-show",
      params: { slug: data.new_form.slug },
    })
    // A copy of a live signature form is live as soon as it exists. The
    // toast says so, with the account's signed documents and, when they run
    // low, the next step.
    const announced = Boolean(data.signed_allowance) && announceSignedAllowance({
      payload: data.signed_allowance,
      workspace: formWorkspace.value,
      surface: 'duplicate',
      action: 'duplicate',
      successTitle: data.message,
    })
    if (announced) notePublished(data.new_form.id)
    else useAlert().success(data.message)
    notifyIntegrationCopyOutcome(data.integration_copy_notice)
  }).catch((error) => {
    // Duplicating into a workspace at its `active_forms` cap is normally
    // handled as a soft coerce (new form starts as draft) on the backend,
    // but in the rare hard-403 case open the targeted upgrade modal
    // instead of a generic failure toast.
    if (isPlanLimitError(error)) {
      handlePlanLimitError(error)
      return
    }
    useAlert().error(readableServerMessage(error) || t('dashboard.toasts.error_duplicate'))
  })
}

/**
 * Some integrations cannot follow a form into its copy: a Zapier or Sheets row
 * is a handle on something outside the product, and an accounting integration
 * has to be re-approved against the new form before it can issue anything.
 * The backend leaves those out or switches them off and says so here.
 *
 * Silence would be read as "everything came across", which is the assumption
 * that makes the omission expensive to discover.
 */
const notifyIntegrationCopyOutcome = (notice) => {
  if (!notice) return

  const skipped = integrationNameList(notice.skipped)
  const deactivated = integrationNameList(notice.deactivated)

  const lines = []
  if (skipped) {
    lines.push(t('dashboard.toasts.duplicate_integrations_skipped', { integrations: skipped }))
  }
  if (deactivated) {
    lines.push(t('dashboard.toasts.duplicate_integrations_deactivated', { integrations: deactivated }))
  }
  if (!lines.length) return

  useAlert().warning(lines.join(' '))
}

const deleteForm = () => {
  const target = deletionTarget.value
  if (deleting.value || !target || !isCurrentDeletion(target)) return
  deleting.value = true
  deleteFormMutation.mutateAsync({ id: target.id, expectedRevision: target.definition_revision }).then((data) => {
    if (!isCurrentDeletion(target)) return
    useAlert().success(data.message)
    showDeleteFormModal.value = false
    emitFormDeleted(target)
    router.push({ name: "home" })
  }).catch((error) => {
    if (!isCurrentDeletion(target)) return
    useAlert().error(isFormRevisionFailure(error) ? t('editor.save_errors.failure_conflict') : (readableServerMessage(error) || t('dashboard.toasts.error_delete')))
  }).finally(() => {
    deleting.value = false
  })
}

const showDraftFormWarningNotification = () => {
  showDraftPublishWarning(user.value, 'dashboard.form_card.draft_warning')
}
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-col flex-wrap items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div>
        <h3 class="text-lg font-medium text-neutral-900">{{ t('workspaces.settings.information.title') }}</h3>
        <p class="mt-1 text-sm text-neutral-500">
          {{ t('workspaces.settings.information.description') }}
        </p>
      </div>
    </div>

    <VForm @submit.prevent="updateProfile" size="sm">
   
        <div class="max-w-sm">
          <TextInput
            :disabled="workspace.is_readonly"
            :form="workspaceForm"
            name="name"
            :label="t('workspaces.settings.information.name_label')"
            :placeholder="t('workspaces.settings.information.name_placeholder')"
            :required="true"
          />
          <TextInput
            :disabled="workspace.is_readonly"
            :form="workspaceForm"
            name="emoji"
            :label="t('workspaces.settings.information.emoji_label')"
            :placeholder="t('workspaces.settings.information.emoji_placeholder')"
            :help="t('workspaces.settings.information.emoji_help')"
          />
        </div>

        <div class="mt-4">
          <UButton
            :disabled="workspace.is_readonly"
            type="submit"
            :loading="workspaceForm.busy"
            color="primary"
          >
            {{ t('workspaces.settings.information.save') }}
          </UButton>
        </div>
    </VForm>

    <div class="pt-8 border-t border-neutral-200">
      <div 
        v-if="workspace.is_admin" 
        class="space-y-2"
      >
        <h4 class="text-red-800 font-medium">{{ t('workspaces.settings.information.delete_title') }}</h4>
        <p class="text-neutral-500 text-sm">
          {{ t('workspaces.settings.information.delete_description') }}
        </p>
        <UButton
          color="error"
          :loading="removeMutation.isPending.value"
          @click="confirmDeleteWorkspace"
        >
          {{ t('workspaces.settings.information.delete_action') }}
        </UButton>
      </div>

      <div 
        v-else
        class="space-y-2"
      >
        <h4 class="text-neutral-900 font-medium">{{ t('workspaces.settings.information.leave_title') }}</h4>
        <p class="text-neutral-500 text-sm">
          {{ t('workspaces.settings.information.leave_description') }}
        </p>
        <UButton
          color="error"
          :loading="leaveMutation.isPending.value"
          @click="leaveWorkSpace"
        >
          {{ t('workspaces.settings.information.leave_action') }}
        </UButton>
      </div>
    </div>
  </div>
</template>

<script setup>
import { readableServerMessage } from '~/lib/server-message.js'
const { t } = useI18n()

const { update, remove, leave } = useWorkspaces()

const alert = useAlert()
const { closeWorkspaceSettings, isWorkspaceSettingsOpen, workspaceSettingsTab } = useAppModals()
const router = useRouter()

const { current: workspace } = useCurrentWorkspace()

let viewGeneration = 0
let disposed = false
watch([() => workspace.value?.id, isWorkspaceSettingsOpen, workspaceSettingsTab], () => {
  viewGeneration++
}, { flush: 'sync' })
onBeforeUnmount(() => { disposed = true })

const departureOptions = (successMessage) => ({
  onMutate: workspaceId => ({
    generation: viewGeneration,
    active: !disposed && isWorkspaceSettingsOpen.value && workspace.value?.id === workspaceId,
  }),
  onSuccess: (data, workspaceId, view) => {
    alert.success(successMessage(data))
    if (!view?.active || disposed || view.generation !== viewGeneration
      || !isWorkspaceSettingsOpen.value || workspace.value?.id !== workspaceId) return

    return closeWorkspaceSettings().then(() => router.push({ name: 'home', query: {} }))
  },
})

const updateMutation = update(() => workspace.value?.id)
const removeMutation = remove(departureOptions(data => data.message || t('workspaces.settings.information.deleted')))
const leaveMutation = leave(departureOptions(() => t('workspaces.settings.information.left')))

// Workspace form
const workspaceForm = ref(useForm({
  name: '',
  emoji: ''
}))

// Update profile
const updateProfile = () => {
  workspaceForm.value.mutate(updateMutation).then(() => {
    useAlert().success(t('workspaces.settings.information.saved'))
  }).catch((error) => {
      console.error('Error updating workspace:', error)
      alert.error(readableServerMessage(error) || t('workspaces.settings.information.save_error'))
  })
}

// Delete workspace confirmation
const confirmDeleteWorkspace = () => {
  const workspaceId = workspace.value.id
  alert.confirm(
    t('workspaces.settings.information.delete_confirm'),
    () => deleteWorkspace(workspaceId)
  )
}

// Delete workspace
const deleteWorkspace = (workspaceId) => {
  return removeMutation.mutateAsync(workspaceId).catch((error) => {
    alert.error(readableServerMessage(error) || t('workspaces.settings.information.delete_error'))
  })
}

// Leave workspace
const leaveWorkSpace = () => {
  const workspaceId = workspace.value.id
  alert.confirm(
    t('workspaces.settings.information.leave_confirm'),
    () => {
      return leaveMutation.mutateAsync(workspaceId).catch((error) => {
        console.error('Error leaving workspace:', error)
        alert.error(readableServerMessage(error) || t('workspaces.settings.information.leave_error'))
      })
    },
  )
}


watch([
  () => workspace.value?.id,
  () => workspace.value?.name,
  () => workspace.value?.icon,
], ([workspaceId], [previousId] = []) => {
  const newWorkspace = workspace.value
  if (newWorkspace) {
    const values = {
      name: newWorkspace.name || '',
      emoji: newWorkspace.icon || ''
    }
    if (workspaceId !== previousId) {
      workspaceForm.value = useForm(values)
    } else {
      workspaceForm.value.fill(values)
    }
  }
}, { immediate: true })
</script> 
<template>
  <div class="space-y-4">
    <div>
      <h3 class="text-lg font-medium text-neutral-900">
        {{ t('workspaces.settings.external_file_links.title') }}
      </h3>
      <p class="mt-1 text-sm text-neutral-500">
        {{ t('workspaces.settings.external_file_links.description') }}
      </p>
    </div>

    <UAlert
      icon="i-heroicons-shield-check"
      color="warning"
      variant="subtle"
      :title="t('workspaces.settings.external_file_links.warning_title')"
      :description="t('workspaces.settings.external_file_links.warning_description')"
    />

    <VForm size="sm">
      <form @submit.prevent="saveChanges">
        <div class="max-w-2xl">
          <OptionSelectorInput
            :form="settingsForm"
            name="expires_in_hours"
            :label="t('workspaces.settings.external_file_links.validity_label')"
            :options="expirationOptions"
            :columns="5"
            seamless
          />
        </div>

        <UButton
          type="submit"
          class="mt-4"
          :loading="settingsForm.busy"
        >
          {{ t('workspaces.settings.external_file_links.save') }}
        </UButton>
      </form>
    </VForm>
  </div>
</template>

<script setup>
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const alert = useAlert()
const { current: workspace } = useCurrentWorkspace()
const { invalidateAll } = useWorkspaces()

const expirationOptions = computed(() => [
  { name: 24, label: t('workspaces.settings.external_file_links.options.hours_24') },
  { name: 72, label: t('workspaces.settings.external_file_links.options.days_3') },
  { name: 168, label: t('workspaces.settings.external_file_links.options.days_7') },
  { name: 336, label: t('workspaces.settings.external_file_links.options.days_14') },
  { name: 720, label: t('workspaces.settings.external_file_links.options.days_30') },
])

const settingsForm = useForm({
  expires_in_hours: 24,
})

function initSettings() {
  settingsForm.expires_in_hours = workspace.value?.settings?.external_file_links?.expires_in_hours || 24
}

function saveChanges() {
  settingsForm
    .put(`/open/workspaces/${workspace.value.id}/external-file-link-settings`, {
      data: {
        expires_in_hours: settingsForm.expires_in_hours,
      },
    })
    .then(() => {
      alert.success(t('workspaces.settings.external_file_links.saved'))
      invalidateAll()
    })
    .catch((error) => {
      alert.error(t('workspaces.settings.external_file_links.save_failed', {
        message: error.response?.data?.message || error.data?.message || t('common.error'),
      }))
    })
}

onMounted(initSettings)
watch(() => workspace.value, initSettings, { deep: true })
</script>

<template>
  <div class="space-y-5">
    <BackofficeEmailsSectionNav />
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="break-words text-lg font-semibold">{{ isNew ? t('admin.backoffice.email_segments.add') : draft.name || '—' }}</h2>
        <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_segments.editor_hint') }}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton color="neutral" variant="outline" class="min-h-11" :icon="backIcon" to="/admin/emails/segments">{{ t('admin.backoffice.email_segments.back') }}</UButton>
        <UButton v-if="!isNew && segment && !segment.is_system" color="error" variant="ghost" class="min-h-11 min-w-11 justify-center" icon="i-heroicons-trash" :disabled="Boolean(loadError) || saving" :aria-label="t('admin.backoffice.email_segments.delete')" data-testid="segment-delete" @click="confirmingDelete = true" />
        <UButton v-if="!isNew" :to="canCompose ? { path: '/admin/emails/broadcasts/new', query: { segment: uuid } } : undefined" color="neutral" variant="outline" class="min-h-11" icon="i-heroicons-paper-airplane" :disabled="!canCompose" data-testid="segment-compose">{{ t('admin.backoffice.email_workbench.email_this_audience') }}</UButton>
        <UButton color="primary" class="min-h-11" icon="i-heroicons-check" :disabled="!canSave" :loading="saving" data-testid="segment-save" @click="save">{{ t('admin.backoffice.email_segments.save') }}</UButton>
      </div>
    </div>
    <UAlert v-if="isDirty" color="warning" variant="subtle" icon="i-heroicons-pencil" :title="t('admin.backoffice.email_editor.unsaved')" data-testid="segment-dirty" />
    <div v-if="loadError" class="space-y-3" role="alert">
      <UAlert color="error" variant="subtle" :title="t('admin.backoffice.list.error_title')" data-testid="segment-load-error" />
      <UButton color="neutral" variant="outline" class="min-h-11" :loading="isFetching" @click="refetch()">{{ t('admin.backoffice.list.retry') }}</UButton>
    </div>
    <USkeleton v-else-if="isLoading" class="h-72 w-full" />
    <template v-else>
      <div v-if="optionsError" class="space-y-2" role="alert" data-testid="segment-options-error">
        <UAlert color="error" variant="subtle" :title="t('admin.backoffice.email_workbench.catalogue_error')" :description="t('admin.backoffice.email_workbench.catalogue_error_help')" />
        <UButton color="neutral" variant="outline" class="min-h-11" :loading="optionsFetching" @click="refetchOptions()">{{ t('admin.backoffice.list.retry') }}</UButton>
      </div>
      <fieldset :disabled="saving" class="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div class="min-w-0 space-y-6">
          <section class="space-y-4">
            <h3 class="text-base font-semibold">{{ t('admin.backoffice.email_segments.section_audience') }}</h3>
            <p class="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{{ t('admin.backoffice.email_workbench.audience_semantics') }}</p>
            <BackofficeEmailsAudienceBuilder v-model="draft.filter" :filters="options?.filters || []" :disabled="Boolean(optionsError) || !options" testid-prefix="segment" :empty-label="t('admin.backoffice.email_segments.filter_empty')" />
          </section>
          <section class="space-y-4 border-t border-neutral-200 pt-5 dark:border-neutral-800">
            <h3 class="text-base font-semibold">{{ t('admin.backoffice.email_segments.section_details') }}</h3>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <UFormField :label="t('admin.backoffice.email_segments.field_name')" required>
                <UInput v-model="draft.name" :dir="fieldDir(draft.name)" class="w-full" data-testid="segment-name" />
              </UFormField>
              <UFormField :label="t('admin.backoffice.email_segments.field_key')" :help="segment?.is_system ? t('admin.backoffice.email_segments.key_locked') : t('admin.backoffice.email_segments.key_help')" required>
                <UInput v-model="draft.key" class="w-full font-mono" dir="ltr" :disabled="Boolean(segment?.is_system)" data-testid="segment-key" />
              </UFormField>
              <UFormField class="sm:col-span-2" :label="t('admin.backoffice.email_segments.field_description')">
                <UTextarea v-model="draft.description" :dir="fieldDir(draft.description)" class="w-full" :rows="2" data-testid="segment-description" />
              </UFormField>
            </div>
          </section>
        </div>
        <aside class="min-w-0 space-y-5 border-t border-neutral-200 pt-5 xl:border-s xl:border-t-0 xl:ps-6 xl:pt-0 dark:border-neutral-800">
          <BackofficeEmailsAudienceInspection :preview="preview" :loading="previewing" :error="previewError" :disabled="Boolean(optionsError) || !options" testid-prefix="segment" @refresh="runPreview" />
          <div v-if="!isNew && segment" class="space-y-2 border-t border-neutral-200 pt-4 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-400">
            <p v-if="segment.creator">{{ t('admin.backoffice.email_segments.created_by', { name: segment.creator.name }) }}</p>
            <p v-if="segment.cached_size_at">{{ t('admin.backoffice.email_segments.size_measured', { time: formatDate(segment.cached_size_at) }) }}</p>
          </div>
        </aside>
      </fieldset>
    </template>
    <UModal v-model:open="confirmingDelete" :title="t('admin.backoffice.email_segments.delete')" :description="t('admin.backoffice.email_segments.delete_confirm')" :dismissible="!mutations.remove.isPending.value" :ui="{ content: 'email-send-review' }">
      <template #body><p class="break-words text-base font-semibold">{{ segment?.name }}</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="outline" class="min-h-11" :disabled="mutations.remove.isPending.value" @click="confirmingDelete = false">{{ t('admin.backoffice.email_workbench.cancel') }}</UButton>
          <UButton color="error" class="min-h-11" :loading="mutations.remove.isPending.value" :disabled="Boolean(loadError) || !segment || segment.is_system" data-testid="segment-confirm-delete" @click="remove">{{ t('admin.backoffice.email_segments.delete') }}</UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>

<script setup>
import cloneDeep from '~/lib/cloneDeep'
import { formatAbsolute } from '~/lib/backoffice/time.js'
import { fieldDir } from '~/lib/bidi.js'
import { useEmailEditorDraft } from '~/composables/useEmailEditorDraft.js'
import { useEmailAudiencePreview } from '~/composables/useEmailAudiencePreview.js'
import { useBackofficeEmailBroadcastMutations, useBackofficeEmailBroadcastOptions, useBackofficeEmailSegment, useBackofficeEmailSegmentMutations } from '~/composables/query/useBackoffice.js'

definePageMeta({ middleware: 'admin', layout: 'dashboard' })
const { t, locale } = useI18n()
const { backIcon } = useAppDirection()
const alert = useAlert()
const route = useRoute()
const router = useRouter()
const uuid = computed(() => String(route.params.uuid))
const isNew = computed(() => uuid.value === 'new')
const { data: detail, isLoading, isFetching, error: loadError, refetch } = useBackofficeEmailSegment(uuid)
const { data: options, error: optionsError, isFetching: optionsFetching, refetch: refetchOptions } = useBackofficeEmailBroadcastOptions()
const mutations = useBackofficeEmailSegmentMutations()
const broadcastMutations = useBackofficeEmailBroadcastMutations()
const segment = computed(() => detail.value?.segment?.uuid === uuid.value ? detail.value.segment : null)
const { draft, isDirty, signature, commit, markClean } = useEmailEditorDraft(segment, { key: '', name: '', description: '', filter: { all: [] } }, {
  map: value => ({ key: value.key, name: value.name, description: value.description || '', filter: value.filter || { all: [] } }),
  confirmLeave: () => window.confirm(t('forms.unsaved_changes_confirm')),
})
const saving = ref(false)
const confirmingDelete = ref(false)
const { preview, previewError, previewing, runPreview } = useEmailAudiencePreview(
  () => ({ filter: { all: draft.filter?.all || [] } }),
  broadcastMutations.preview,
  () => t('admin.backoffice.email_segments.preview_failed'),
)
const canSave = computed(() => !loadError.value && !isLoading.value && !optionsError.value && options.value
  && Boolean(draft.name.trim() && /^[a-z0-9._-]+$/.test(draft.key)) && !saving.value && (isNew.value || isDirty.value))
const canCompose = computed(() => Boolean(segment.value) && !isDirty.value && !saving.value && !loadError.value)

function save() {
  if (!canSave.value) { alert.error(t('admin.backoffice.email_workbench.save_audience_requirements')); return }
  const submitted = signature()
  const payload = cloneDeep({ key: draft.key, name: draft.name.trim(), description: draft.description || null, filter: { all: draft.filter?.all || [] } })
  saving.value = true
  const request = isNew.value ? mutations.create.mutateAsync(payload) : mutations.update.mutateAsync({ uuid: uuid.value, payload })
  return request.then(saved => {
    commit(saved, submitted)
    alert.success(t('admin.backoffice.email_segments.saved'))
    if (isNew.value && saved?.uuid) return router.replace(`/admin/emails/segments/${saved.uuid}`)
  }).catch(error => alert.error(error?.data?.message || t('admin.backoffice.email_segments.save_failed')))
    .finally(() => { saving.value = false })
}
function remove() {
  if (!segment.value || segment.value.is_system || loadError.value || mutations.remove.isPending.value) return
  return mutations.remove.mutateAsync(uuid.value).then(() => {
    confirmingDelete.value = false
    markClean()
    alert.success(t('admin.backoffice.email_segments.deleted'))
    return router.replace('/admin/emails/segments')
  }).catch(error => alert.error(error?.data?.message || t('admin.backoffice.email_segments.delete_failed')))
}
const formatDate = value => formatAbsolute(value, { locale: locale.value })
useChildBreadcrumbs(() => [
  { label: t('admin.backoffice.email_segments.title'), to: '/admin/emails/segments' },
  { label: isNew.value ? t('admin.backoffice.email_segments.add') : draft.name || '—' },
])
useHead({ title: () => draft.name || t('admin.backoffice.email_segments.title') })
</script>

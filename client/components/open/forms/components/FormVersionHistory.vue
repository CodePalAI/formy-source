<template>
  <UModal v-model:open="open" title="היסטוריית גרסאות">
    <UButton
      color="neutral"
      variant="outline"
      size="sm"
      icon="i-heroicons-clock"
      label="היסטוריית גרסאות"
    />

    <template #body>
      <div v-if="isLoading" class="space-y-2">
        <USkeleton class="h-10 w-full" />
        <USkeleton class="h-10 w-full" />
      </div>
      <p v-else-if="!versions.length" class="text-center text-neutral-500 py-6">
        אין עדיין גרסאות שמורות.
      </p>
      <ul v-else class="divide-y divide-neutral-200">
        <li
          v-for="v in versions"
          :key="v.id"
          class="flex items-center justify-between gap-2 py-2"
        >
          <div class="min-w-0">
            <div class="truncate font-medium">{{ v.title || 'ללא כותרת' }}</div>
            <div class="text-xs text-neutral-500">
              <span dir="ltr">{{ formatDate(v.created_at) }}</span><span v-if="v.creator"> · {{ v.creator }}</span>
            </div>
          </div>
          <UButton
            size="xs"
            color="neutral"
            variant="soft"
            label="שחזור"
            :loading="restoringId === v.id"
            :disabled="restoringId !== null"
            @click="onRestore(v.id)"
          />
        </li>
      </ul>
    </template>
  </UModal>
</template>

<script setup>
import { formatDateTime } from '~/lib/utils.js'
import { useFormVersions } from '~/composables/query/forms/useFormVersions'
import { savedFormFromResponse, snapshotFormDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'

const props = defineProps({
  form: { type: Object, required: true },
})
const emit = defineEmits(['restored'])
const { t } = useI18n()

const open = ref(false)
const reviewedForm = ref(null)
watch(open, (shown) => {
  reviewedForm.value = shown ? snapshotFormDefinition(props.form, ['workspace_id', 'slug']) : null
}, { flush: 'sync' })
watch(() => props.form.id, () => { open.value = false }, { flush: 'sync' })
onBeforeUnmount(() => { reviewedForm.value = null })
const isCurrent = (target) => open.value && reviewedForm.value === target && props.form.id === target.id
const restoringId = ref(null)
const { list, restore, invalidate } = useFormVersions()

const { data, isFetching } = list(() => props.form.workspace_id, () => props.form.id, {
  enabled: computed(() => open.value),
})
const versions = computed(() => data.value ?? [])
const isLoading = computed(() => isFetching.value)

const formatDate = (value) => formatDateTime(value, 'he-IL')

const onRestore = async (id) => {
  const target = reviewedForm.value
  if (restoringId.value !== null || !target || !isCurrent(target)) return
  restoringId.value = id
  try {
    const res = await restore(target.workspace_id, target.id, id, target.definition_revision)
    invalidate(target.id)
    if (!isCurrent(target)) return
    const restored = savedFormFromResponse(res, target.id, target.definition_revision)
    if (props.form.definition_revision > restored.definition_revision) {
      useAlert().error(t('editor.save_errors.failure_conflict'))
      return
    }
    useAlert().success('הגרסה שוחזרה בהצלחה')
    emit('restored', restored)
    open.value = false
  } catch (error) {
    if (!isCurrent(target)) return
    useAlert().error(isFormRevisionFailure(error) ? t('editor.save_errors.failure_conflict') : 'שחזור הגרסה נכשל')
  } finally {
    restoringId.value = null
  }
}
</script>

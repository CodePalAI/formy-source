<template>
  <UModal v-model:open="open" title="תבנית PDF" :ui="{ content: 'sm:max-w-2xl' }">
    <UButton
      color="neutral"
      variant="outline"
      size="sm"
      icon="i-heroicons-document-text"
      label="תבנית PDF"
    />

    <template #body>
      <div class="space-y-4">
        <p class="text-sm text-neutral-500">
          מקמו שדות מהטופס על גבי עמוד A4. הערכים מהתגובות ימוקמו בקואורדינטות (במ"מ) שתגדירו.
        </p>
        <p v-if="loadingConfiguration" class="text-sm text-neutral-500" role="status">{{ $t('common.loading') }}</p>
        <p v-if="loadError" class="text-sm text-red-600" role="alert">{{ loadError }}</p>
        <p v-if="revisionFailure" class="text-sm text-red-600" role="alert">{{ $t(`editor.save_errors.failure_${revisionFailure}`) }}</p>
        <UButton
          v-if="revisionFailure"
          color="neutral"
          variant="outline"
          :label="$t('editor.save_errors.review_latest')"
          @click="reviewLatest"
        />
        <UFormField label="שם התבנית">
          <UInput v-model="name" :dir="fieldDir(name)" class="w-full" :disabled="configurationRevision === null || busy" placeholder="לדוגמה: חוזה שכירות" />
        </UFormField>

        <div class="space-y-2 max-h-80 overflow-auto">
          <div
            v-for="field in inputFields"
            :key="field.id"
            class="flex items-center gap-2 border border-neutral-200 rounded-lg p-2 text-sm"
          >
            <UCheckbox v-model="enabled[field.id]" :disabled="configurationRevision === null || busy" :aria-label="field.name" />
            <span class="flex-grow truncate">{{ field.name }}</span>
            <UInput v-model.number="coords[field.id].x" type="number" dir="ltr" size="xs" :disabled="configurationRevision === null || busy" :ui="{ base: 'w-16' }" placeholder="x" />
            <UInput v-model.number="coords[field.id].y" type="number" dir="ltr" size="xs" :disabled="configurationRevision === null || busy" :ui="{ base: 'w-16' }" placeholder="y" />
            <UInput v-model.number="coords[field.id].width" type="number" dir="ltr" size="xs" :disabled="configurationRevision === null || busy" :ui="{ base: 'w-16' }" placeholder="רוחב" />
          </div>
        </div>

        <div class="flex justify-end">
          <UButton label="שמירה" :loading="busy" :disabled="configurationRevision === null || !!revisionFailure" @click="save" />
        </div>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { usePdfTemplates } from '~/composables/query/forms/usePdfTemplates'
import { fieldDir } from '~/lib/bidi.js'
import { hasFormDefinitionRevision, snapshotFormDefinition, reconcileRelatedDefinition } from '~/lib/forms/definition-revision'
import { isFormRevisionFailure } from '~/lib/forms/form-save-errors'

const props = defineProps({ form: { type: Object, required: true } })

const open = ref(false)
const busy = ref(false)
const name = ref('')
const enabled = reactive({})
const coords = reactive({})
const existingId = ref(null)
const configurationRevision = ref(null)
const reviewedForm = ref(null)
const loadingConfiguration = ref(false)
const loadError = ref('')
const revisionFailure = ref(null)
const { t } = useI18n()

const { list, create, update, invalidate } = usePdfTemplates()

const inputFields = computed(() =>
  ((reviewedForm.value ?? props.form).properties || []).filter((p) => p.type && !p.type.startsWith('nf-')),
)

watch(inputFields, (fields) => fields.forEach((f) => {
  if (!coords[f.id]) {
    enabled[f.id] = false
    coords[f.id] = { x: 20, y: 20, width: 60 }
  }
}), { immediate: true })

const { refetch } = list(() => props.form.workspace_id, () => props.form.id, {
  enabled: false,
})
const isCurrent = (target) => open.value && reviewedForm.value === target && props.form.id === target.id

watch(() => props.form.id, () => { open.value = false }, { flush: 'sync' })
onBeforeUnmount(() => { reviewedForm.value = null })
watch(open, (isOpen) => {
  configurationRevision.value = null
  reviewedForm.value = isOpen ? snapshotFormDefinition(props.form, ['workspace_id', 'properties', 'slug']) : null
  loadingConfiguration.value = isOpen
  busy.value = false
  loadError.value = ''
  revisionFailure.value = null
  if (!isOpen) return
  const target = reviewedForm.value
  refetch({ throwOnError: true }).then(({ data: configuration }) => {
    if (!isCurrent(target)) return
    if (!hasFormDefinitionRevision(target.id, configuration)
      || configuration.definition_revision < target.definition_revision
      || !Array.isArray(configuration.templates)
      || configuration.templates.some(template => !Number.isSafeInteger(template?.id) || template.id < 1
        || typeof template.name !== 'string'
        || (template.zones != null && (!Array.isArray(template.zones)
          || template.zones.some(zone => !zone || typeof zone.field_id !== 'string'))))) {
      throw new Error('invalid_pdf_configuration')
    }
    configurationRevision.value = configuration.definition_revision
    const template = configuration.templates[0]
    existingId.value = template?.id ?? null
    name.value = template?.name ?? ''
    inputFields.value.forEach((field) => {
      enabled[field.id] = false
      coords[field.id] = { x: 20, y: 20, width: 60, page: 1, font_size: 12 }
    })
    ;(template?.zones || []).forEach((zone) => {
      if (coords[zone.field_id]) {
        enabled[zone.field_id] = true
        coords[zone.field_id] = {
          x: zone.x, y: zone.y, width: zone.width ?? 60,
          page: zone.page ?? 1, font_size: zone.font_size ?? 12,
        }
      }
    })
  }).catch(() => {
    if (isCurrent(target)) loadError.value = t('editor.pdf_template_load_failed')
  }).finally(() => {
    if (isCurrent(target)) loadingConfiguration.value = false
  })
}, { flush: 'sync' })

const reviewLatest = () => {
  const latest = useRouter().resolve({ name: 'forms-slug-edit', params: { slug: reviewedForm.value.slug ?? reviewedForm.value.id } })
  window.open(latest.href, '_blank', 'noopener,noreferrer')
}

const save = async () => {
  if (busy.value) return
  const target = reviewedForm.value
  if (revisionFailure.value) {
    useAlert().error(t(`editor.save_errors.failure_${revisionFailure.value}`))
    return
  }
  if (!target || !isCurrent(target) || configurationRevision.value === null) {
    useAlert().error(t('editor.pdf_template_load_failed'))
    return
  }
  busy.value = true
  try {
    const submitted = { ...target, definition_revision: configurationRevision.value }
    const zones = inputFields.value
      .filter((f) => enabled[f.id])
      .map((f) => ({ field_id: f.id, ...coords[f.id] }))
    const payload = { name: name.value || 'תבנית', zones, expected_revision: submitted.definition_revision }
    const response = existingId.value
      ? await update(target.workspace_id, target.id, existingId.value, payload)
      : await create(target.workspace_id, target.id, payload)
    invalidate(target.id)
    if (!isCurrent(target)) return
    if (!hasFormDefinitionRevision(target.id, response) || response.definition_revision < submitted.definition_revision) {
      throw new Error('invalid_save_response')
    }
    reconcileRelatedDefinition(props.form, submitted, response)
    useAlert().success('תבנית ה-PDF נשמרה')
    open.value = false
  } catch (error) {
    if (!isCurrent(target)) return
    if (isFormRevisionFailure(error) || error?.message === 'invalid_save_response') {
      revisionFailure.value = isFormRevisionFailure(error) ? 'conflict' : 'unconfirmed'
      return
    }
    useAlert().error('שמירת התבנית נכשלה')
  } finally {
    if (isCurrent(target)) busy.value = false
  }
}
</script>

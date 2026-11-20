<template>
  <UModal
    v-model:open="isOpen"
    :title="$t('document_template.editor_title')"
    :description="$t('document_template.editor_description')"
    :dismissible="!busy"
    :close="!busy"
    :ui="{ content: 'sm:max-w-6xl', body: 'min-w-0' }"
  >
    <template #body>
      <div class="min-w-0 space-y-5 ph-no-capture ph-sensitive sentry-block rr-block" data-clarity-mask="true" data-journey-private>
        <p class="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
          {{ $t('document_template.ordinary_signature_notice') }}
        </p>
        <p v-if="!uploadAvailable" role="status" class="text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
          {{ $t('document_template.unavailable') }}
        </p>
        <div class="space-y-3 rounded-lg border border-neutral-200 p-4 dark:border-neutral-700">
          <CheckboxInput
            v-model="visibilityAccepted"
            name="document_source_visibility"
            :label="$t('document_template.visibility_consent')"
            :disabled="busy || !uploadAvailable"
            wrapper-class="mb-0"
          />
          <input
            :id="fileInputId"
            ref="sourceFileInput"
            type="file"
            accept="application/pdf,.pdf"
            :aria-label="template ? $t('document_template.replace_source') : $t('document_template.choose_source')"
            :disabled="!canUpload"
            class="hidden"
            @change="upload"
          >
          <div class="flex flex-wrap items-center gap-3">
            <UButton
              type="button"
              color="neutral"
              variant="outline"
              icon="i-heroicons-document-arrow-up"
              class="min-h-11"
              :aria-controls="fileInputId"
              :aria-describedby="`${fileInputId}-help`"
              :disabled="!canUpload"
              @click="openSourcePicker"
            >{{ template ? $t('document_template.replace_source') : $t('document_template.choose_source') }}</UButton>
            <bdi v-if="template?.file_name" class="min-w-0 break-words text-sm text-neutral-700 dark:text-neutral-200">{{ template.file_name }}</bdi>
          </div>
          <p :id="`${fileInputId}-help`" class="text-xs leading-5 text-neutral-600 dark:text-neutral-300">{{ $t('document_template.source_help') }}</p>
          <UButton
            v-if="template"
            type="button"
            color="error"
            variant="ghost"
            class="min-h-11"
            :disabled="busy || form.busy"
            @click="removeSource"
          >{{ $t('document_template.remove_source') }}</UButton>
        </div>

        <p v-if="busy" role="status" class="text-sm text-neutral-600">{{ $t('document_template.saving') }}</p>
        <div v-if="error" role="alert" class="space-y-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p>{{ error }}</p>
          <UButton v-if="conflict" type="button" color="neutral" variant="outline" :disabled="busy" @click="refreshSource">
            {{ $t('document_template.load_latest') }}
          </UButton>
        </div>
        <p v-if="savedMessage" role="status" class="text-sm text-green-700 dark:text-green-400">{{ savedMessage }}</p>

        <div v-if="template" class="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div class="min-w-0 space-y-3">
            <DocumentTemplatePreview
              v-model:page="page"
              :template="draftTemplate"
              :fields="fields"
              :editable="!busy"
              :selected-zone="selectedZoneId"
              @ready="sourceReady = true; sourceFailed = false"
              @loading="sourceReady = false"
              @error="sourceReady = false; sourceFailed = $event !== 'invalid_mapping'"
              @place="placeField"
              @select-zone="selectZone"
            />
            <UButton v-if="sourceFailed" type="button" color="neutral" variant="outline" class="min-h-11" :disabled="busy" @click="refreshSource">
              {{ $t('document_template.load_latest') }}
            </UButton>
          </div>
          <div class="min-w-0 space-y-4">
            <p class="text-sm leading-6 text-neutral-600 dark:text-neutral-300">{{ $t('document_template.mapping_help') }}</p>
            <SelectInput
              v-model="selectedFieldId"
              name="document_field"
              :label="$t('document_template.choose_field')"
              :options="fieldOptions"
              :disabled="busy"
              wrapper-class="mb-0"
            />
            <p v-if="!fields.length" class="text-sm text-neutral-600">{{ $t('document_template.no_fields') }}</p>
            <UButton type="button" color="neutral" variant="outline" class="min-h-11" :disabled="!canPlace" @click="placeField({ page, x: 0.1, y: 0.1 })">
              {{ $t('document_template.add_placement') }}
            </UButton>
            <p class="text-xs leading-5 text-neutral-600 dark:text-neutral-300">{{ $t('document_template.keyboard_help') }}</p>
            <p v-if="zones.length >= DOCUMENT_MAX_ZONES" class="text-sm text-neutral-600">{{ $t('document_template.placement_limit', { max: DOCUMENT_MAX_ZONES }) }}</p>

            <div v-if="zones.length" class="space-y-2">
              <h3 class="text-sm font-semibold text-neutral-800 dark:text-neutral-100">{{ $t('document_template.placements') }}</h3>
              <ul class="max-h-48 space-y-1 overflow-y-auto rounded-md border border-neutral-200 p-1">
                <li v-for="zone in zones" :key="zone.id">
                  <button
                    type="button"
                    class="min-h-11 w-full rounded-md px-3 py-2 text-start text-sm focus-visible:outline-2 focus-visible:outline-brand-500"
                    :class="selectedZoneId === zone.id ? 'bg-brand-50 text-brand-800' : 'text-neutral-700 hover:bg-neutral-100'"
                    :aria-pressed="selectedZoneId === zone.id"
                    :disabled="busy"
                    @click="selectZone(zone.id)"
                  >{{ $t('document_template.placement_label', { field: fieldName(zone.field_id), page: zone.page }) }}</button>
                </li>
              </ul>
            </div>

            <div v-if="selectedZone" class="space-y-3 rounded-lg border border-neutral-200 p-3">
              <SelectInput
                :model-value="selectedZone.page"
                name="document_zone_page"
                :label="$t('document_template.page')"
                :options="pageOptions"
                :disabled="busy"
                wrapper-class="mb-0"
                @update:model-value="setZoneNumber('page', $event)"
              />
              <div class="grid grid-cols-2 gap-3">
                <TextInput
                  v-for="control in zoneControls"
                  :key="control"
                  :model-value="selectedZone[control]"
                  :name="`document_zone_${control}`"
                  :label="$t(`document_template.${control}`)"
                  native-type="number"
                  dir="ltr"
                  :min="control === 'font_size' ? 6 : 0"
                  :max="control === 'font_size' ? 36 : 1"
                  :step="control === 'font_size' ? 1 : 0.01"
                  :disabled="busy"
                  wrapper-class="mb-0"
                  @update:model-value="setZoneNumber(control, $event)"
                />
              </div>
              <UButton type="button" color="error" variant="ghost" class="min-h-11" :disabled="busy" @click="removeZone">
                {{ $t('document_template.remove_placement') }}
              </UButton>
            </div>
            <p v-if="!validZones" role="alert" class="text-sm text-red-700">{{ $t('document_template.invalid_zones') }}</p>
          </div>
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-end gap-3">
        <p class="me-auto text-xs text-neutral-600 dark:text-neutral-300">{{ $t('document_template.saved_separately') }}</p>
        <UButton type="button" color="neutral" variant="ghost" class="min-h-11" :disabled="busy" @click="isOpen = false">
          {{ $t('common.close') }}
        </UButton>
        <UButton type="button" class="min-h-11" :disabled="!canSave" :loading="pendingAction === 'save'" @click="save">
          {{ $t('document_template.save_placements') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import DocumentTemplatePreview from './DocumentTemplatePreview.vue'
import SelectInput from '~/components/forms/core/SelectInput.vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { useDocumentTemplates } from '~/composables/query/forms/useDocumentTemplates'
import { documentTemplatesApi } from '~/api/documentTemplates'
import { DOCUMENT_MAX_BYTES, DOCUMENT_MAX_ZONES, createDocumentZone, documentFields, isDocumentTemplate, validDocumentZone } from '~/lib/forms/document-template'
import { readableMessage, readableServerMessage } from '~/lib/server-message'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  form: { type: Object, required: true },
})
const emit = defineEmits(['update:modelValue'])
const { t, locale } = useI18n()
const fileInputId = `document-source-${useId()}`
const sourceFileInput = ref(null)
const template = ref(props.form.document_template || null)
const zones = ref(copyZones(template.value))
const selectedZoneId = ref(null)
const selectedFieldId = ref(null)
const page = ref(1)
const visibilityAccepted = ref(false)
const pendingAction = ref(null)
const sourceReady = ref(false)
const sourceFailed = ref(false)
const error = ref('')
const conflict = ref(false)
const savedMessage = ref('')
const zoneControls = ['x', 'y', 'width', 'height', 'font_size']
const formId = computed(() => props.form.id)
const mutations = useDocumentTemplates()
const uploadMutation = mutations.upload(formId)
const updateMutation = mutations.update(formId)
const removeMutation = mutations.remove(formId)
const busy = computed(() => pendingAction.value !== null)
const uploadAvailable = computed(() => props.form.document_templates_available !== false)
const canUpload = computed(() => visibilityAccepted.value && !busy.value && !!props.form.id && !props.form.busy && uploadAvailable.value)
const fields = computed(() => documentFields(props.form.properties))
const fieldOptions = computed(() => fields.value.map(field => ({ name: field.name, value: field.id })))
const pageOptions = computed(() => (template.value?.pages || []).map((_, index) => ({ name: String(index + 1), value: index + 1 })))
const draftTemplate = computed(() => ({ ...template.value, zones: zones.value }))
const selectedZone = computed(() => zones.value.find(zone => zone.id === selectedZoneId.value))
const dirty = computed(() => JSON.stringify(zones.value) !== JSON.stringify(template.value?.zones || []))
const validZones = computed(() => !template.value || zones.value.every(zone => validDocumentZone(zone, template.value, fields.value)))
const canPlace = computed(() => sourceReady.value && !busy.value && zones.value.length < DOCUMENT_MAX_ZONES && fields.value.some(field => field.id === selectedFieldId.value))
const canSave = computed(() => template.value && sourceReady.value && dirty.value && validZones.value && !busy.value && !props.form.busy && !conflict.value)
const isOpen = computed({
  get: () => props.modelValue,
  set: value => {
    if (busy.value) return
    if (!value && dirty.value && !window.confirm(t('document_template.discard_changes'))) return
    emit('update:modelValue', value)
  },
})
let disposed = false

function copyZones(value) {
  return (value?.zones || []).map(zone => ({ ...zone }))
}
function fieldName(id) {
  return fields.value.find(field => field.id === id)?.name || t('document_template.missing_field')
}
function showError(reason) {
  if (disposed) return
  const status = reason?.response?.status ?? reason?.statusCode ?? reason?.status
  conflict.value = status === 409
  const validation = Object.values(reason?.data?.errors || {}).flat().find(message => typeof message === 'string')
  error.value = conflict.value ? t('document_template.stale_revision')
    : readableMessage(validation, { locale: locale.value }) || readableServerMessage(reason, { locale: locale.value }) || t('document_template.save_failed')
}
function applyResponse(response, message, { upload = false } = {}) {
  if (disposed) return
  if (template.value?.revision_hash !== response.document_template?.revision_hash) sourceReady.value = false
  template.value = response.document_template
  zones.value = copyZones(template.value)
  // Deliberately do not call resetAndFill or update other authored settings.
  props.form.document_template = response.document_template
  if (typeof response.document_templates_available === 'boolean') {
    props.form.document_templates_available = response.document_templates_available
  }
  if (upload) props.form.presentation_style = 'classic'
  if (upload && response.pdf_settings?.enabled === true) {
    props.form.pdf_settings = { ...props.form.pdf_settings, enabled: true }
  }
  selectedZoneId.value = null
  page.value = 1
  conflict.value = false
  savedMessage.value = t(message)
}
function openSourcePicker() {
  if (canUpload.value) sourceFileInput.value?.click()
}
function upload(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || !canUpload.value) return
  savedMessage.value = ''
  error.value = ''
  if (!/\.pdf$/i.test(file.name) || (file.type && file.type !== 'application/pdf') || file.size > DOCUMENT_MAX_BYTES || file.size === 0) {
    error.value = t('document_template.invalid_file')
    return
  }
  if (template.value && !window.confirm(t('document_template.replace_confirm'))) return
  pendingAction.value = 'upload'
  uploadMutation.mutateAsync({ file, revision_hash: template.value?.revision_hash })
    .then(response => applyResponse(response, 'document_template.source_saved', { upload: true }))
    .catch(showError)
    .finally(() => { pendingAction.value = null })
}
function removeSource() {
  if (busy.value || props.form.busy || !template.value || !window.confirm(t('document_template.remove_confirm'))) return
  pendingAction.value = 'remove'
  error.value = ''
  savedMessage.value = ''
  removeMutation.mutateAsync({ revision_hash: template.value.revision_hash })
    .then(response => applyResponse(response, 'document_template.source_removed'))
    .catch(showError)
    .finally(() => { pendingAction.value = null })
}
function placeField(point) {
  if (!canPlace.value) return
  const field = fields.value.find(field => field.id === selectedFieldId.value)
  const zone = createDocumentZone(field, point.page, point)
  zones.value.push(zone)
  selectedZoneId.value = zone.id
  savedMessage.value = ''
}
function selectZone(id) {
  selectedZoneId.value = id
  const zone = zones.value.find(zone => zone.id === id)
  if (zone) page.value = zone.page
}
function setZoneNumber(key, value) {
  if (!selectedZone.value || busy.value) return
  selectedZone.value[key] = value === '' || value === null ? null : Number(value)
  if (key === 'page' && Number.isInteger(selectedZone.value.page) && selectedZone.value.page >= 1 && selectedZone.value.page <= template.value.pages.length) {
    page.value = selectedZone.value.page
  }
  savedMessage.value = ''
}
function removeZone() {
  if (busy.value) return
  zones.value = zones.value.filter(zone => zone.id !== selectedZoneId.value)
  selectedZoneId.value = null
  savedMessage.value = ''
}
function save() {
  if (!canSave.value) return
  pendingAction.value = 'save'
  error.value = ''
  savedMessage.value = ''
  updateMutation.mutateAsync({ revision_hash: template.value.revision_hash, zones: copyZones({ zones: zones.value }) })
    .then(response => applyResponse(response, 'document_template.placements_saved'))
    .catch(showError)
    .finally(() => { pendingAction.value = null })
}
function refreshSource() {
  if (busy.value || (dirty.value && !window.confirm(t('document_template.discard_changes')))) return
  pendingAction.value = 'refresh'
  error.value = ''
  savedMessage.value = ''
  documentTemplatesApi.refresh(formId.value).then(response => {
    const form = response.form || response
    if (!Object.hasOwn(form, 'document_template') || (form.document_template !== null && !isDocumentTemplate(form.document_template))) {
      throw new Error('Missing document configuration')
    }
    applyResponse({
      document_template: form.document_template,
      document_templates_available: form.document_templates_available,
    }, 'document_template.latest_loaded')
  }).catch(showError).finally(() => { pendingAction.value = null })
}
watch(() => props.form.document_template?.revision_hash, hash => {
  if (hash === template.value?.revision_hash) return
  if (dirty.value) {
    conflict.value = true
    error.value = t('document_template.stale_revision')
    return
  }
  template.value = props.form.document_template || null
  zones.value = copyZones(template.value)
  selectedZoneId.value = null
})
onBeforeUnmount(() => { disposed = true })
</script>

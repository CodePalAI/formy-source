<template>
  <PdfSourceViewer
    :template="template"
    :page="currentPage"
    :editable="editable"
    @update:page="setPage"
    @loading="onLoading"
    @ready="onReady"
    @error="onError"
    @place="$emit('place', $event)"
  >
    <template #before-pages>
      <p v-if="!mappedFieldsAvailable" role="alert" class="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">
        {{ $t('document_template.mapping_unavailable') }}
      </p>
    </template>
    <template #default="{ pageWidth }">
      <div v-if="mappedFieldsAvailable" class="pointer-events-none absolute inset-0 overflow-hidden">
        <component
          :is="editable ? 'button' : 'div'"
          v-for="zone in pageZones"
          :key="zone.id"
          :type="editable ? 'button' : undefined"
          :aria-label="editable ? $t('document_template.edit_zone', { field: fieldName(zone) }) : undefined"
          :aria-pressed="editable ? selectedZone === zone.id : undefined"
          :data-zone-id="zone.id"
          class="absolute min-w-0 overflow-hidden whitespace-pre-wrap break-words text-start leading-tight text-black"
          :class="editable ? ['pointer-events-auto border bg-brand-50/80 px-1 focus-visible:outline-2 focus-visible:outline-brand-700', selectedZone === zone.id ? 'border-brand-700 ring-1 ring-brand-600' : 'border-brand-400'] : ''"
          :style="zoneStyle(zone, pageWidth)"
          dir="auto"
          @click.stop="editable && $emit('select-zone', zone.id)"
        >
          <img
            v-if="signature(zone)"
            :src="signature(zone)"
            :alt="$t('document_template.signature_attached')"
            class="h-full w-full object-contain"
          >
          <span v-else>{{ zoneText(zone) }}</span>
        </component>
      </div>
    </template>
  </PdfSourceViewer>
</template>

<script setup>
import PdfSourceViewer from './PdfSourceViewer.vue'
import { documentAnswerText, documentFields, safeDocumentSignature } from '~/lib/forms/document-template'

const props = defineProps({
  template: { type: Object, required: true },
  fields: { type: Array, default: () => [] },
  answers: { type: Object, default: () => ({}) },
  page: { type: Number, default: null },
  editable: { type: Boolean, default: false },
  selectedZone: { type: String, default: null },
})
const emit = defineEmits(['ready', 'loading', 'error', 'update:page', 'place', 'select-zone'])
const { t } = useI18n()
const localPage = ref(1)
const sourceEvidence = ref(null)
const currentPage = computed(() => props.page ?? localPage.value)
const pageZones = computed(() => (props.template.zones || []).filter(zone => zone.page === currentPage.value))
const fieldsById = computed(() => Object.fromEntries(documentFields(props.fields).map(field => [field.id, field])))
const mappedFieldsAvailable = computed(() => Array.isArray(props.template.zones)
  && props.template.zones.every(zone => zone && Object.hasOwn(fieldsById.value, zone.field_id)))

function forwardReadiness() {
  if (!mappedFieldsAvailable.value) {
    emit('error', 'invalid_mapping')
  } else if (sourceEvidence.value && sourceEvidence.value.revisionHash === props.template.revision_hash
    && sourceEvidence.value?.sha256 === props.template.sha256) {
    emit('ready', sourceEvidence.value)
  }
}
function onLoading() {
  sourceEvidence.value = null
  emit('loading')
}
function onReady(evidence) {
  sourceEvidence.value = evidence
  forwardReadiness()
}
function onError(error) {
  sourceEvidence.value = null
  emit('error', error)
}
watch(mappedFieldsAvailable, forwardReadiness, { immediate: true })

function setPage(page) {
  localPage.value = page
  emit('update:page', page)
}
function fieldName(zone) {
  const field = fieldsById.value[zone.field_id]
  return field?.name || field?.label || t('document_template.missing_field')
}
function answer(zone) {
  const field = fieldsById.value[zone.field_id]
  return props.answers?.[zone.field_id] ?? field?.value ?? (field?.signed ? true : null)
}
function signature(zone) {
  return fieldsById.value[zone.field_id]?.type === 'signature' ? safeDocumentSignature(answer(zone)) : null
}
function zoneText(zone) {
  return props.editable ? fieldName(zone) : documentAnswerText(answer(zone), fieldsById.value[zone.field_id], t)
}
function zoneStyle(zone, width) {
  return {
    left: `${zone.x * 100}%`,
    top: `${zone.y * 100}%`,
    width: `${zone.width * 100}%`,
    height: `${zone.height * 100}%`,
    fontSize: `${zone.font_size * width / (props.template.pages[currentPage.value - 1]?.width || 1)}px`,
  }
}
watch(() => props.template.source_id, () => { localPage.value = 1 })
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('forms.create.import.title')"
    :description="t('forms.create.import.description')"
    :dismissible="!busy"
    :close="!busy"
    :ui="{ content: 'sm:max-w-lg' }"
  >
    <UButton
      v-if="showTrigger"
      color="neutral"
      variant="outline"
      icon="i-heroicons-arrow-down-tray"
      :label="t('forms.create.import.trigger')"
    />

    <template #body>
      <form id="form-import-form" class="space-y-5" @submit.prevent="submit">
        <UFormField :label="t('forms.create.import.provider_label')">
          <USelect
            v-model="provider"
            :items="providerItems"
            value-key="value"
            class="w-full"
            :disabled="busy"
          />
        </UFormField>

        <UFormField :label="t('forms.create.import.file_label')">
          <label
            class="flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-5 py-6 text-center transition-[border-color,background-color] focus-within:ring-2 focus-within:ring-brand-400 focus-within:ring-offset-2"
            :class="isDragging ? 'border-brand-500 bg-brand-50' : 'border-ink-300 bg-ink-50 hover:border-brand-400 hover:bg-brand-50/40'"
            @dragenter.prevent="isDragging = !busy"
            @dragover.prevent="isDragging = !busy"
            @dragleave.prevent="isDragging = false"
            @drop.prevent="onDrop"
          >
            <input
              ref="fileInput"
              type="file"
              accept="application/json,.json"
              class="sr-only"
              :disabled="busy"
              @change="onFileChange"
            >
            <UIcon name="i-heroicons-arrow-up-tray" class="h-6 w-6 text-ink-500" aria-hidden="true" />
            <span class="mt-2 text-sm font-medium text-ink-800">{{ t('forms.create.import.drop_title') }}</span>
            <span class="mt-1 text-xs leading-5 text-ink-500">{{ t('forms.create.import.drop_hint') }}</span>
          </label>
        </UFormField>

        <div v-if="selectedFile" class="flex min-w-0 items-center gap-3 rounded-lg bg-ink-50 px-3 py-2.5">
          <UIcon name="i-heroicons-document-text" class="h-5 w-5 shrink-0 text-ink-500" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium text-ink-800" dir="auto">{{ selectedFile.name }}</p>
            <p class="text-xs text-ink-500">{{ formatFileSize(selectedFile.size) }}</p>
          </div>
          <UButton
            type="button"
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-x-mark"
            :aria-label="t('forms.create.import.remove_file')"
            :disabled="busy"
            @click="clearFile"
          />
        </div>

        <p v-if="isReading" class="text-sm text-ink-600" role="status">{{ t('forms.create.import.reading') }}</p>
        <p v-if="error" class="text-sm text-red-700" role="alert">{{ error }}</p>
      </form>
    </template>

    <template #footer>
      <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          :label="t('common.cancel')"
          :disabled="busy"
          class="justify-center"
          @click="open = false"
        />
        <UButton
          type="submit"
          form="form-import-form"
          color="primary"
          icon="i-heroicons-arrow-down-tray"
          :label="t('forms.create.import.submit')"
          :disabled="!payload || busy"
          :loading="busy"
          class="justify-center"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { formsApi } from '~/api/forms'
import { readableServerMessage } from '~/lib/server-message.js'
import { useFormPresence } from '~/composables/useFormPresence'

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024
const SUPPORTED_PROVIDERS = ['typeform', 'tally', 'google_forms', 'fillout']

const props = defineProps({
  modelValue: { type: Boolean, default: undefined },
  showTrigger: { type: Boolean, default: true },
  navigateOnSuccess: { type: Boolean, default: true },
  defaultSource: { type: String, default: 'typeform' },
})

const emit = defineEmits(['update:modelValue', 'close', 'imported'])
const { t, locale } = useI18n()
const { current: workspace } = useCurrentWorkspace()
const { markHasForms } = useFormPresence()

const localOpen = ref(false)
const provider = ref('typeform')
const payload = ref(null)
const selectedFile = ref(null)
const error = ref('')
const busy = ref(false)
const isReading = ref(false)
const isDragging = ref(false)
const fileInput = ref(null)
let fileReadVersion = 0
let active = true

const isControlled = computed(() => props.modelValue !== undefined)
const open = computed({
  get: () => isControlled.value ? props.modelValue : localOpen.value,
  set: (value) => {
    if (!value && busy.value) return
    localOpen.value = value
    emit('update:modelValue', value)
    if (!value) emit('close')
  },
})

const providerItems = [
  { label: 'Typeform', value: 'typeform' },
  { label: 'Tally', value: 'tally' },
  { label: 'Google Forms', value: 'google_forms' },
  { label: 'Fillout', value: 'fillout' },
]

function formatFileSize(bytes) {
  return new Intl.NumberFormat(locale?.value || 'he', { maximumFractionDigits: 1 }).format(bytes / 1024) + ' KB'
}

function clearFile() {
  fileReadVersion += 1
  payload.value = null
  selectedFile.value = null
  error.value = ''
  isReading.value = false
  if (fileInput.value) fileInput.value.value = ''
}

function acceptFile(file) {
  if (busy.value) return
  clearFile()
  if (!file) return
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    error.value = t('forms.create.import.file_too_large')
    return
  }

  const readVersion = fileReadVersion
  selectedFile.value = file
  isReading.value = true
  file.text()
    .then((text) => {
      if (readVersion !== fileReadVersion) return
      const parsed = JSON.parse(text)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('invalid_import_shape')
      }
      payload.value = parsed
    })
    .catch((fileError) => {
      if (readVersion !== fileReadVersion) return
      payload.value = null
      error.value = fileError?.message === 'invalid_import_shape'
        ? t('forms.create.import.invalid_shape')
        : t('forms.create.import.invalid_json')
    })
    .finally(() => {
      if (readVersion === fileReadVersion) isReading.value = false
    })
}

function acceptFiles(files) {
  if (busy.value) return
  if (files?.length > 1) {
    clearFile()
    error.value = t('forms.create.import.multiple_files')
    return
  }
  acceptFile(files?.[0])
}

function onFileChange(event) {
  acceptFiles(event.target.files)
}

function onDrop(event) {
  isDragging.value = false
  acceptFiles(event.dataTransfer?.files)
}

function submit() {
  if (!payload.value || busy.value) return
  if (!workspace.value?.id) {
    error.value = t('forms.create.import.workspace_unavailable')
    return
  }

  busy.value = true
  error.value = ''
  formsApi.import({
    workspace_id: workspace.value.id,
    provider: provider.value,
    payload: payload.value,
  })
    .then((response) => {
      if (!active) return
      if (!response?.form?.slug) {
        error.value = t('forms.create.import.failed')
        return
      }
      useAlert().success(t('forms.create.import.success'))
      markHasForms()
      emit('imported', response.form)
      busy.value = false
      open.value = false
      if (props.navigateOnSuccess && response.form?.slug) {
        return navigateTo({ name: 'forms-slug-edit', params: { slug: response.form.slug } })
      }
      return null
    })
    .catch((importError) => {
      if (!active) return
      error.value = readableServerMessage(importError) || t('forms.create.import.failed')
    })
    .finally(() => {
      busy.value = false
    })
}

watch(open, (isOpen) => {
  clearFile()
  isDragging.value = false
  if (isOpen) {
    provider.value = SUPPORTED_PROVIDERS.includes(props.defaultSource) ? props.defaultSource : 'typeform'
  }
}, { immediate: true })

onBeforeUnmount(() => {
  active = false
  clearFile()
})
</script>

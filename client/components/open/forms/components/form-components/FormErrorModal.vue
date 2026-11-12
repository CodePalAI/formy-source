<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-xl' }"
    :title="modalTitle"
  >
    <template #body>
      <div
        data-testid="form-save-error-modal"
        class="space-y-4"
        role="alert"
        aria-live="assertive"
      >
        <p
          v-if="hasStructuredErrors"
          class="text-sm text-neutral-600"
        >
          {{ t('editor.save_errors.intro') }}
        </p>

        <div
          v-for="group in fieldGroups"
          :key="group.key"
          :data-testid="`form-save-error-field-${group.fieldId || group.fieldIndex}`"
          class="rounded-lg border border-neutral-200 bg-white p-4"
        >
          <div class="flex items-start gap-3">
            <div class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
              <UIcon
                name="i-heroicons-exclamation-circle"
                class="size-5"
                aria-hidden="true"
              />
            </div>

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0">
                  <p class="truncate font-medium text-neutral-900">
                    {{ fieldLabel(group) }}
                  </p>
                  <p
                    v-if="fieldTypeLabel(group.fieldType)"
                    class="mt-0.5 text-xs text-neutral-500"
                  >
                    {{ fieldTypeLabel(group.fieldType) }}
                  </p>
                </div>

                <UButton
                  v-if="group.canNavigate"
                  color="primary"
                  variant="soft"
                  size="sm"
                  icon="i-heroicons-pencil-square"
                  :aria-label="t('editor.save_errors.edit_field_aria', { name: fieldLabel(group) })"
                  :data-testid="`edit-form-field-${group.fieldId || group.fieldIndex}`"
                  @click="editField(group)"
                >
                  {{ t('editor.save_errors.edit_field') }}
                </UButton>
              </div>

              <ul class="mt-3 space-y-1 text-sm text-red-700">
                <li
                  v-for="message in displayMessages(group)"
                  :key="message"
                  class="flex gap-2"
                >
                  <span aria-hidden="true">•</span>
                  <span>{{ message }}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <div
          v-if="generalErrors.length > 0"
          data-testid="form-save-general-errors"
          class="rounded-lg border border-red-200 bg-red-50 p-4"
        >
          <div
            v-for="error in generalErrors"
            :key="error.key"
            class="not-last:mb-4"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <p class="font-medium text-red-900">
                  {{ generalErrorLabel(error) }}
                </p>
                <ul class="mt-2 space-y-1 text-sm text-red-700">
                  <li
                    v-for="message in displayMessages(error)"
                    :key="message"
                    class="flex gap-2"
                  >
                    <span aria-hidden="true">•</span>
                    <span>{{ message }}</span>
                  </li>
                </ul>
              </div>

              <UButton
                v-if="error.target"
                color="primary"
                variant="soft"
                size="sm"
                icon="i-heroicons-arrow-top-right-on-square"
                :data-testid="`open-form-setting-${error.target.tab}`"
                @click="editGeneral(error)"
              >
                {{ t(error.target.actionLabelKey) }}
              </UButton>
            </div>
          </div>
        </div>

        <div
          v-if="!hasStructuredErrors"
          data-testid="form-save-error-fallback"
          class="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {{ resolvedFallbackMessage }}
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton
          v-if="failure?.action"
          color="primary"
          variant="soft"
          :icon="failure.action === 'forms' ? backIcon : undefined"
          @click="resolveFailure"
        >
          {{ t(failure.actionLabelKey) }}
        </UButton>
        <UButton
          v-if="failure?.canRetry"
          color="primary"
          icon="i-heroicons-arrow-path"
          data-testid="retry-form-save"
          @click="retrySave"
        >
          {{ t('editor.save_errors.retry') }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          @click="closeModal"
        >
          {{ t('common.close') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import blocksTypes from '~/data/blocks_types.json'
import { isTechnicalFormSaveMessage } from '~/lib/forms/form-save-errors'

const props = defineProps({
  show: { type: Boolean, required: true },
  errorSummary: {
    type: Object,
    default: () => ({
      fieldGroups: [],
      generalErrors: [],
      issueCount: 0,
      fieldCount: 0,
      fallbackMessage: null,
      failure: null,
    }),
  },
})

const emit = defineEmits(['close', 'edit-field', 'edit-general', 'retry', 'resolve-failure'])

const { t, te } = useI18n()
const { backIcon } = useAppDirection()

const fieldGroups = computed(() => props.errorSummary?.fieldGroups || [])
const generalErrors = computed(() => props.errorSummary?.generalErrors || [])
const failure = computed(() => props.errorSummary?.failure || null)
const resolvedFallbackMessage = computed(() => {
  if (failure.value?.messageKey) return t(failure.value.messageKey)
  return t('editor.save_errors.general_fallback')
})
const hasStructuredErrors = computed(
  () => fieldGroups.value.length > 0 || generalErrors.value.length > 0,
)

const modalTitle = computed(() => {
  const fieldCount = fieldGroups.value.length
  const generalCount = generalErrors.value.length
  const issueCount = fieldCount + generalCount

  if (issueCount === 0) {
    return t('editor.save_errors.title_generic')
  }

  if (generalCount === 0) {
    return t('editor.save_errors.title_fields', { count: fieldCount }, fieldCount)
  }

  return t('editor.save_errors.title_issues', { count: issueCount }, issueCount)
})

const isOpen = computed({
  get: () => props.show,
  set: (value) => {
    if (!value) {
      emit('close')
    }
  },
})

function fieldLabel(group) {
  return group.fieldName || t('editor.save_errors.untitled_field', { number: group.fieldIndex + 1 })
}

function fieldTypeLabel(fieldType) {
  if (!fieldType) return null

  // `data/blocks_types.json` is already Hebraised in Formy (titles like "טקסט"),
  // so it is the localisation source for block names.
  return blocksTypes[fieldType]?.title || fieldType
}

function generalErrorLabel(error) {
  const localeKey = `editor.save_errors.group_${error.sectionKey || error.rootKey}`
  if (te(localeKey)) return t(localeKey)

  return t('editor.save_errors.group_other')
}

function displayMessages(error) {
  if (error.messageKey) {
    const params = { ...error.messageParams }
    if (params.providerLabelKey) {
      params.provider = t(params.providerLabelKey)
      delete params.providerLabelKey
    }
    return [t(error.messageKey, params)]
  }

  const messages = error.messages || []
  const safeMessages = messages.filter(message => !isTechnicalFormSaveMessage(message))
  if (safeMessages.length === messages.length) return safeMessages

  return [...safeMessages, t('editor.save_errors.technical_issue')]
}

function editField(group) {
  emit('edit-field', group)
}

function editGeneral(error) {
  emit('edit-general', error)
}

function retrySave() {
  emit('retry')
}

function resolveFailure() {
  emit('resolve-failure', failure.value)
}

function closeModal() {
  isOpen.value = false
}
</script>

<template>
  <SettingsSection
    icon="i-heroicons-document"
    :title="$t('document_template.settings_title')"
    :description="$t('document_template.settings_description')"
  >
    <p v-if="form.document_template" class="break-words text-sm text-neutral-700 ph-no-capture sentry-block rr-block" data-clarity-mask="true" data-journey-private dir="auto">
      {{ form.document_template.file_name }}
    </p>
    <p v-if="!form.id" class="text-sm text-neutral-600">{{ $t('document_template.save_form_first') }}</p>
    <p v-if="form.document_templates_available === false" role="status" class="text-sm text-neutral-600 dark:text-neutral-300">
      {{ $t('document_template.unavailable') }}
    </p>
    <UButton
      type="button"
      color="neutral"
      variant="outline"
      class="min-h-11"
      :disabled="!form.id || form.busy || (form.document_templates_available === false && !form.document_template)"
      @click="open = true"
    >
      {{ form.document_template ? $t('document_template.edit_document') : $t('document_template.add_document') }}
    </UButton>
    <FormDocumentEditor v-if="open" :key="form.id" v-model="open" :form="form" />
  </SettingsSection>
</template>

<script setup>
import SettingsSection from '../components/form-components/settings/SettingsSection.vue'
import FormDocumentEditor from './FormDocumentEditor.vue'

defineProps({ form: { type: Object, required: true } })
const open = ref(false)
</script>

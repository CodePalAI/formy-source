<template>
  <div class="space-y-1 text-xs leading-5 text-neutral-600 dark:text-neutral-300" data-testid="document-conversion-note">
    <p v-if="hasLimits">
      {{ t(studio ? 'forms.create.ai.document.studio_limits' : 'forms.create.ai.document.attachment_limits', {
        mb: megabytes(studio ? limits.studio_upload_max_bytes : limits.ai_attachment_max_bytes),
        units: fmt(limits.max_reading_units),
      }) }}
    </p>
    <details>
      <summary class="cursor-pointer rounded-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
        {{ t('forms.create.ai.document.reading_details') }}
      </summary>
      <div class="mt-1 space-y-1">
        <p v-if="Number(limits?.text_segment_chars) > 0">
          {{ t('forms.create.ai.document.reading_units', { chars: fmt(limits.text_segment_chars) }) }}
        </p>
        <p>{{ t('forms.create.ai.document.partial_expectation') }}</p>
      </div>
    </details>
  </div>
</template>

<script setup>
const props = defineProps({
  limits: { type: Object, default: null },
  studio: { type: Boolean, default: false },
})

const { t, locale } = useI18n()
const hasLimits = computed(() => Number(props.limits?.max_reading_units) > 0
  && Number(props.studio ? props.limits?.studio_upload_max_bytes : props.limits?.ai_attachment_max_bytes) > 0)
const fmt = value => Number(value).toLocaleString(locale.value)
const megabytes = bytes => fmt(Number(bytes) / (1024 * 1024))
</script>

<template>
  <div>
    <div class="grid grid-cols-2 gap-2">
      <text-input
        name="min_label"
        :form="field"
        :label="$t('editor.field_options.endpoint_labels.min')"
        :placeholder="$t('editor.field_options.endpoint_labels.min_placeholder')"
        :max-char-limit="MAX_LENGTH"
      />
      <text-input
        name="max_label"
        :form="field"
        :label="$t('editor.field_options.endpoint_labels.max')"
        :placeholder="$t('editor.field_options.endpoint_labels.max_placeholder')"
        :max-char-limit="MAX_LENGTH"
      />
    </div>

    <!--
      Both or neither. One caption on its own reads as a label for the whole
      question rather than for the end it sits under, which is worse than
      having none — the respondent still cannot tell which end is which.
    -->
    <p
      v-if="isLopsided"
      class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
    >
      <UIcon
        name="i-heroicons-exclamation-triangle-20-solid"
        class="mt-0.5 size-3.5 shrink-0"
      />
      <span>{{ $t('editor.field_options.endpoint_labels.lopsided') }}</span>
    </p>
    <InputHelp
      v-else
      :help="$t('editor.field_options.endpoint_labels.help')"
    />
  </div>
</template>

<script setup>
import InputHelp from '~/components/forms/core/components/InputHelp.vue'

/**
 * Captions for the two ends of a `scale` or `slider`.
 *
 * A bare 1-5 row does not say which end is good — which is the entire question
 * a Likert or NPS scale is asking. Without these the author's only way to say
 * it was to write it into the field name or the help text, where it sits far
 * from the numbers it describes.
 */
const props = defineProps({
  field: { type: Object, required: true },
})

// Long enough for "Extremely dissatisfied", short enough that two of them still
// fit on one line of a phone.
const MAX_LENGTH = 30

const isLopsided = computed(() => {
  const min = String(props.field.min_label ?? '').trim()
  const max = String(props.field.max_label ?? '').trim()
  return Boolean(min) !== Boolean(max)
})
</script>

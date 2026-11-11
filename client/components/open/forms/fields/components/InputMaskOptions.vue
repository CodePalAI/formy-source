<template>
  <UPopover
    v-if="!field.multi_lines && !field.secret_input"
    arrow
    :content="{ side: 'left', align: 'center' }"
  >
    <UButton
      class="mt-4"
      block
      color="neutral"
      variant="outline"
      :trailing-icon="field.input_mask ? 'i-heroicons-check-circle' : ''"
      :label="$t('editor.field_options.input_mask.button')"
    />
    <template #content>
      <div class="w-72 p-4 text-start">
        <div class="mb-3 flex items-center justify-between">
          <h4 class="text-sm font-medium">
            {{ $t('editor.field_options.input_mask.title') }}
          </h4>
          <UButton
            v-if="crisp.isEnabled"
            icon="i-heroicons-question-mark-circle"
            size="xs"
            color="neutral"
            variant="ghost"
            @click="crisp.openHelpdeskArticle('how-to-set-mask-pattern-197qqps')"
          />
        </div>

        <TextInput
          name="input_mask"
          :form="field"
          :label="$t('editor.field_options.input_mask.pattern')"
          placeholder="999-999-9999"
          dir="ltr"
          @update:model-value="onInputMaskChange"
        >
          <template #help>
            <InputHelp>
              <div class="space-y-1">
                <div><code class="rounded bg-gray-100 px-1 dark:bg-gray-700">9</code> {{ $t('editor.field_options.input_mask.digit') }}</div>
                <div><code class="rounded bg-gray-100 px-1 dark:bg-gray-700">a</code> {{ $t('editor.field_options.input_mask.letter') }}</div>
                <div><code class="rounded bg-gray-100 px-1 dark:bg-gray-700">*</code> {{ $t('editor.field_options.input_mask.alphanumeric') }}</div>
                <div><code class="rounded bg-gray-100 px-1 dark:bg-gray-700">?</code> {{ $t('editor.field_options.input_mask.optional') }}</div>
              </div>
            </InputHelp>
          </template>
        </TextInput>

        <OptionSelectorInput
          v-if="field.input_mask"
          v-model="field.slot_char"
          name="slot_char"
          class="mt-3"
          :label="$t('editor.field_options.input_mask.placeholder')"
          :help="$t('editor.field_options.input_mask.placeholder_help')"
          :options="placeholderOptions"
          :columns="5"
          seamless
        />

        <div class="mt-4 border-t border-gray-200 pt-3 dark:border-gray-700">
          <div class="mb-2 text-xs text-gray-500 dark:text-gray-400">
            {{ $t('editor.field_options.input_mask.templates') }}
          </div>
          <div class="flex flex-wrap gap-1">
            <UButton
              v-for="template in commonPatterns"
              :key="template.pattern"
              size="xs"
              color="neutral"
              variant="soft"
              :label="template.label"
              @click="applyTemplate(template.pattern)"
            />
          </div>
        </div>

        <UButton
          v-if="field.input_mask"
          class="mt-3"
          block
          size="sm"
          color="neutral"
          variant="ghost"
          icon="i-heroicons-x-mark"
          :label="$t('editor.field_options.input_mask.remove')"
          @click="clearMask"
        />
      </div>
    </template>
  </UPopover>
</template>

<script setup>
const props = defineProps({
  field: { type: Object, required: true },
})

const { t } = useI18n()
const crisp = useCrisp()
const allowedMaskCharacters = /^[9a*().\s\-?]*$/

const placeholderOptions = ['_', '#', '•', '○', '▢'].map(value => ({ name: value, label: value }))
// Israeli formats: mobile 05X-XXX-XXXX, landline 0X-XXX-XXXX, 9-digit ת.ז.,
// and the 7-digit postal code in use since 2013. Upstream shipped US phone
// and ZIP+4 patterns, which never match anything a respondent here types.
const commonPatterns = [
  { label: t('editor.field_options.input_mask.mobile'), pattern: '999-999-9999' },
  { label: t('editor.field_options.input_mask.landline'), pattern: '99-999-9999' },
  { label: t('editor.field_options.input_mask.national_id'), pattern: '999999999' },
  { label: t('editor.field_options.input_mask.postal'), pattern: '9999999' },
  { label: t('editor.field_options.input_mask.date'), pattern: '99-99-9999' },
  { label: t('editor.field_options.input_mask.card'), pattern: '9999 9999 9999 9999' },
]

const enableMaskMode = () => {
  props.field.multi_lines = false
  props.field.secret_input = false
  props.field.slot_char ||= '_'
}

const onInputMaskChange = (value) => {
  if (typeof value !== 'string') return
  if (value && !allowedMaskCharacters.test(value)) {
    props.field.input_mask = value.replace(/[^9a*().\s\-?]/g, '')
  }
  if (value) enableMaskMode()
}

const applyTemplate = (pattern) => {
  props.field.input_mask = pattern
  enableMaskMode()
}

const clearMask = () => {
  props.field.input_mask = null
  props.field.slot_char = null
}
</script>

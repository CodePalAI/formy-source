<template>
  <UModal
    v-model:open="isOpen"
    :ui="{ content: 'sm:max-w-md', title: 'text-lg font-semibold text-ink-900' }"
    :content="{ dir: direction }"
    :title="$t('dashboard.form_row.actions.rename')"
    :dismissible="!loading"
    :close="{ disabled: loading }"
  >
    <template #body>
      <div class="space-y-3">
        <label :for="inputId" class="block text-sm font-medium text-ink-700">
          {{ $t('dashboard.form_card.name_label') }}
        </label>
        <UInput
          v-model="title"
          :id="inputId"
          :dir="fieldDir(title)"
          autofocus
          :disabled="loading"
          :maxlength="120"
          :aria-invalid="!!errorMessage"
          :aria-describedby="errorMessage ? `${inputId}-error` : undefined"
          :ui="{ base: 'w-full' }"
          @keydown.enter.prevent="submit"
        />
        <p v-if="errorMessage" :id="`${inputId}-error`" class="text-sm text-red-600" role="alert">
          {{ errorMessage }}
        </p>
      </div>
    </template>

    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          color="neutral"
          variant="outline"
          :disabled="loading"
          @click="close"
        >
          {{ $t('common.cancel') }}
        </UButton>
        <UButton
          color="primary"
          :loading="loading"
          :disabled="!canSubmit"
          @click="submit"
        >
          {{ $t('common.save') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  form: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  errorMessage: { type: String, default: '' },
})

const emit = defineEmits(['update:modelValue', 'submit'])
const { direction } = useAppDirection()
const inputId = `rename-form-${useId()}`

const isOpen = computed({
  get: () => props.modelValue,
  set: (v) => {
    if (!props.loading) emit('update:modelValue', v)
  },
})

const title = ref('')
const expectedRevision = ref(null)

watch(
  () => [props.modelValue, props.form?.id],
  () => {
    if (props.modelValue) {
      title.value = props.form?.title ?? ''
      expectedRevision.value = props.form?.definition_revision
    }
  },
  { immediate: true },
)

const canSubmit = computed(() => {
  const trimmed = title.value.trim()
  return !props.loading && trimmed.length > 0 && trimmed.length <= 120 && trimmed !== props.form?.title
})

function close() {
  if (props.loading) return
  emit('update:modelValue', false)
}

function submit() {
  if (!canSubmit.value) return
  emit('submit', { id: props.form.id, title: title.value.trim(), expectedRevision: expectedRevision.value })
}
</script>

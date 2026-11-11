<template>
  <UModal
    v-model:open="isOpen"
    :title="isEdit ? $t('dashboard.folders.edit_title') : $t('dashboard.folders.create_title')"
    :ui="{ content: 'sm:max-w-md', title: 'text-lg font-semibold text-ink-900' }"
    :content="{ dir: direction }"
  >
    <template #body>
      <div class="space-y-4">
        <div class="space-y-1.5">
          <label :for="inputId" class="block text-sm font-medium text-ink-700">{{ $t('dashboard.folders.name_label') }}</label>
          <UInput
            :id="inputId"
            v-model="name"
            :dir="fieldDir(name)"
            name="folder_name"
            autocomplete="off"
            autofocus
            :disabled="saving"
            :aria-invalid="!!errorMessage"
            :aria-describedby="errorMessage ? `${inputId}-error` : undefined"
            :maxlength="80"
            :placeholder="$t('dashboard.folders.name_placeholder')"
            :ui="{ base: 'w-full' }"
            @keydown.enter.prevent="submit"
          />
        </div>

        <fieldset class="space-y-1.5">
          <legend class="block text-sm font-medium text-ink-700">{{ $t('dashboard.folders.color_label') }}</legend>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="token in COLOR_TOKENS"
              :key="token"
              type="button"
              class="flex h-9 w-9 items-center justify-center rounded-full t-fast focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-60"
              :class="[swatchClass(token), color === token ? 'ring-2 ring-offset-2 ring-ink-400' : '']"
              :aria-label="$t(`dashboard.folders.colors.${token}`)"
              :aria-pressed="color === token"
              :disabled="saving"
              @click="color = token"
            >
              <UIcon v-if="color === token" name="i-heroicons-check" class="h-4 w-4 text-white" />
            </button>
          </div>
        </fieldset>

        <p v-if="errorMessage" :id="`${inputId}-error`" role="alert" aria-live="polite" class="text-sm text-red-600">{{ errorMessage }}</p>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="outline" :disabled="saving" @click="close">
          {{ $t('dashboard.folders.cancel') }}
        </UButton>
        <UButton color="primary" :loading="saving" :disabled="!canSubmit" @click="submit">
          {{ $t('dashboard.folders.save') }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, toRef, useId, watch } from 'vue'
import { useFolders } from '~/composables/query/useFolders'
import { useAppDirection } from '~/composables/useAppDirection'
import { fieldDir } from '~/lib/bidi.js'

const COLOR_TOKENS = ['brand', 'accent', 'amber', 'emerald', 'rose', 'violet', 'slate']

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  workspaceId: { type: [Number, String, null], default: null },
  folder: { type: Object, default: null },
})

const emit = defineEmits(['update:modelValue', 'saved'])

const { t } = useI18n()
const { direction } = useAppDirection()
const inputId = `folder-name-${useId()}`
const { success: successToast, error: errorToast } = useAlert()

const isOpen = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})
const isEdit = computed(() => !!props.folder?.id)

const name = ref('')
const color = ref('brand')
const errorMessage = ref('')
const pendingRequest = shallowRef(null)
let viewGeneration = 0
let disposed = false

watch(
  [() => props.modelValue, () => props.folder?.id, () => props.workspaceId],
  () => {
    viewGeneration++
    pendingRequest.value = null
    if (props.modelValue) {
      name.value = props.folder?.name ?? ''
      color.value = props.folder?.color ?? 'brand'
      errorMessage.value = ''
    }
  },
  { immediate: true, flush: 'sync' }
)
onBeforeUnmount(() => { disposed = true })

const { create, update } = useFolders(toRef(props, 'workspaceId'), { enabled: false })
const createMutation = create()
const updateMutation = update()
const saving = computed(() => pendingRequest.value !== null)

const canSubmit = computed(() => !saving.value && name.value.trim().length > 0 && name.value.trim().length <= 80)

function swatchClass(token) {
  const map = {
    brand: 'bg-brand-500',
    accent: 'bg-accent-500',
    amber: 'bg-amber-500',
    emerald: 'bg-emerald-500',
    rose: 'bg-rose-500',
    violet: 'bg-violet-500',
    slate: 'bg-slate-400',
  }
  return map[token] ?? 'bg-brand-500'
}

function close() {
  if (saving.value) return
  emit('update:modelValue', false)
}

function submit() {
  if (!canSubmit.value || saving.value) return
  const payload = { name: name.value.trim(), color: color.value }
  const operation = { generation: viewGeneration, editing: isEdit.value }
  pendingRequest.value = operation
  const ownsView = () => !disposed && props.modelValue && viewGeneration === operation.generation

  const request = operation.editing
    ? updateMutation.mutateAsync({ id: props.folder.id, data: payload })
    : createMutation.mutateAsync(payload)

  request.then((folder) => {
    successToast(operation.editing ? t('dashboard.folders.updated') : t('dashboard.folders.created'))
    if (!ownsView()) return
    emit('saved', folder)
    emit('update:modelValue', false)
  }).catch(() => {
    if (ownsView()) errorMessage.value = t('dashboard.folders.error')
    errorToast(t('dashboard.folders.error'))
  }).finally(() => {
    if (pendingRequest.value === operation) pendingRequest.value = null
  })
}
</script>

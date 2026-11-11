<template>
  <div class="flex flex-col gap-3">
    <div
      class="relative flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center transition-[border-color,background-color] duration-150"
      :class="dragging ? 'border-brand-500 bg-brand-50' : 'border-ink-300 bg-ink-50/70'"
      data-testid="studio-template-word-drop"
      @dragenter.prevent.stop="onDragOver"
      @dragover.prevent.stop="onDragOver"
      @dragleave.prevent.stop="onDragLeave"
      @drop.prevent.stop="onDrop"
    >
      <template v-if="busy">
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-xs ring-1 ring-ink-200" aria-hidden="true">
          <UIcon name="i-heroicons-arrow-path" class="h-6 w-6 motion-safe:animate-spin" />
        </span>
        <p class="mt-3 text-sm font-semibold text-ink-900" role="status">{{ t('studio.templates.uploading') }}</p>
        <p v-if="fileName" class="mt-1 max-w-full truncate text-sm text-ink-600" dir="auto" :title="fileName">{{ fileName }}</p>
      </template>

      <template v-else>
        <span class="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-xs ring-1 ring-ink-200" aria-hidden="true">
          <UIcon name="i-heroicons-document-arrow-up" class="h-6 w-6" />
        </span>
        <p class="mt-3 text-sm font-semibold text-ink-900">{{ t('studio.templates.upload_drop') }}</p>
        <UButton
          class="mt-3"
          color="primary"
          size="lg"
          icon="i-heroicons-document-plus"
          :label="t('studio.templates.upload_choose')"
          data-testid="studio-template-word-choose"
          @click="input?.click()"
        />
        <p class="mt-3 text-xs text-ink-600">{{ t('studio.templates.upload_hint') }}</p>
      </template>

      <input
        ref="input"
        type="file"
        :accept="WORD_ACCEPT"
        class="sr-only"
        tabindex="-1"
        aria-hidden="true"
        data-testid="studio-template-word-input"
        @change="onPick"
      >
    </div>

    <p
      v-if="error"
      class="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm leading-6 text-red-800 ring-1 ring-inset ring-red-200"
      role="alert"
      data-testid="studio-template-word-error"
    >
      <UIcon name="i-heroicons-exclamation-triangle" class="mt-1 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
      <span>{{ error }}</span>
    </p>
  </div>
</template>

<script setup>
/** One Word file for a template: dropped or chosen, then handed up (`file`). */
import { ref } from 'vue'
import { WORD_ACCEPT } from '~/lib/studio/templates'

const props = defineProps({
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  fileName: { type: String, default: '' },
})

const emit = defineEmits(['file'])

const { t } = useI18n()
const input = ref(null)
const dragging = ref(false)

function onDragOver() {
  if (!props.busy) dragging.value = true
}

function onDragLeave(event) {
  if (event.currentTarget?.contains?.(event.relatedTarget)) return
  dragging.value = false
}

function onDrop(event) {
  dragging.value = false
  if (props.busy) return
  const file = event.dataTransfer?.files?.[0]
  if (file) emit('file', file)
}

function onPick(event) {
  const file = event.target?.files?.[0]
  if (file) emit('file', file)
  event.target.value = ''
}

/** Opens the file chooser, for a "העלאת קובץ אחר" elsewhere on the page. */
function choose() {
  input.value?.click()
}

defineExpose({ choose })
</script>

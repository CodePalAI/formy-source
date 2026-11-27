<template>
  <div class="flex min-w-0 flex-col overflow-hidden rounded-lg border border-ink-200 bg-ink-50/70 focus-within:border-brand-500 sm:flex-row sm:items-stretch">
    <code
      :id="id"
      dir="ltr"
      :class="[
        'min-w-0 flex-1 overflow-x-auto px-3 py-2.5 font-mono text-[0.8125rem] leading-6 text-ink-900 selection:bg-brand-100',
        block ? 'whitespace-pre' : wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-nowrap',
      ]"
      tabindex="0"
      :aria-label="label"
    >{{ value }}</code>
    <button
      type="button"
      class="flex min-h-11 shrink-0 items-center justify-center gap-1.5 border-t border-ink-200 bg-white px-3 sm:min-w-24 sm:border-s sm:border-t-0 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-600"
      :aria-describedby="id"
      @click="copyValue"
    >
      <Icon :name="done ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'" class="size-4" aria-hidden="true" />
      <span>{{ done ? t('mcp.connect.copied') : t('mcp.connect.copy') }}</span>
    </button>
    <span class="sr-only" aria-live="polite">{{ done ? t('mcp.connect.copied_value', { label }) : '' }}</span>
  </div>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'

const props = defineProps({
  value: { type: String, required: true },
  label: { type: String, required: true },
  block: { type: Boolean, default: false },
  wrap: { type: Boolean, default: false },
})

const { t } = useI18n()
const id = useId()
const { copy } = useClipboard({ legacy: true })
const done = ref(false)
let timer = null

function copyValue() {
  return Promise.resolve(copy(props.value)).then(() => {
    done.value = true
    clearTimeout(timer)
    timer = setTimeout(() => { done.value = false }, 2000)
  }).catch(() => {
    done.value = false
  })
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

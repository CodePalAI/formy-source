<template>
  <div>
    <h3 class="text-base font-semibold text-ink-950">{{ t('mcp.connect.prompts_title') }}</h3>
    <ul class="mt-3 divide-y divide-ink-100 border-y border-ink-100">
      <li v-for="n in 3" :key="n" class="flex items-center gap-3 py-2">
        <Icon name="i-heroicons-chat-bubble-left-ellipsis" class="size-5 shrink-0 text-ink-400" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-[0.9375rem] leading-relaxed text-ink-800">{{ prompt(n) }}</p>
        <UButton
          color="neutral"
          variant="ghost"
          class="min-h-11 min-w-11 justify-center"
          :icon="copied === n ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'"
          :aria-label="copied === n ? t('mcp.connect.copied') : t('mcp.connect.copy_prompt')"
          @click="copyPrompt(n)"
        />
      </li>
    </ul>
    <p class="mt-3 max-w-[70ch] text-sm leading-relaxed text-ink-600">{{ t(authoring ? 'mcp.connect.prompts_help' : 'mcp.connect.prompts_help_read') }}</p>
    <span class="sr-only" aria-live="polite">{{ copied ? t('mcp.connect.copied') : '' }}</span>
  </div>
</template>

<script setup>
import { useClipboard } from '@vueuse/core'

// Only offer a form-creation request when the server currently exposes draft authoring.
const props = defineProps({ authoring: { type: Boolean, default: false } })

const { t } = useI18n()
const { copy } = useClipboard({ legacy: true })
const copied = ref(0)
let timer = null

function prompt(n) {
  return t(n === 3 && !props.authoring ? 'mcp.connect.prompt_3_read' : `mcp.connect.prompt_${n}`)
}

function copyPrompt(n) {
  return Promise.resolve(copy(prompt(n))).then(() => {
    copied.value = n
    clearTimeout(timer)
    timer = setTimeout(() => { copied.value = 0 }, 2000)
  }).catch(() => { copied.value = 0 })
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<!--
  A personal prefilled link the assistant prepared, as the owner takes it away.

  The assistant does not send anything. This card is the hand-over: who the
  link is for, the values it opens the form with, the address itself, and the
  two things to do with it — copy it into a message, or open it to check. The
  line under the recipient says outright that nothing was sent, because a chat
  reply that mentions a client by name reads, to someone in a hurry, like a
  message that went to them.
-->
<template>
  <div
    class="mt-2.5 rounded-xl border border-ink-200 bg-white p-3"
    data-testid="ai-chat-prefill-link"
  >
    <div class="flex items-start gap-2">
      <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700" aria-hidden="true">
        <UIcon name="i-heroicons-link" class="h-3.5 w-3.5" />
      </span>
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold leading-5 text-ink-900" data-testid="ai-chat-prefill-link-recipient">
          {{ t('editor.ai_chat.prefill_links.title', { recipient: link.recipient || t('editor.ai_chat.prefill_links.recipient_fallback') }) }}
        </p>
        <p class="text-xs leading-5 text-ink-600">{{ t('editor.ai_chat.prefill_links.send_yourself') }}</p>
      </div>
    </div>

    <dl
      v-if="link.fields.length"
      class="mt-2 space-y-0.5 text-xs leading-5"
      :aria-label="t('editor.ai_chat.prefill_links.values_label')"
    >
      <div
        v-for="(field, index) in link.fields"
        :key="`${field.id}-${index}`"
        class="flex flex-wrap items-baseline gap-x-1.5"
        data-testid="ai-chat-prefill-link-field"
      >
        <dt class="text-ink-500">{{ field.name }}:</dt>
        <dd class="min-w-0 font-medium text-ink-800 [overflow-wrap:anywhere]" dir="auto">{{ displayValue(field) }}</dd>
        <dd
          v-if="field.locked && !rolledBack"
          class="inline-flex items-center gap-0.5 text-ink-500"
          data-testid="ai-chat-prefill-link-locked"
        >
          <UIcon name="i-heroicons-lock-closed" class="h-3 w-3" aria-hidden="true" />
          {{ t('editor.ai_chat.prefill_links.locked') }}
        </dd>
      </div>
    </dl>

    <code
      :id="urlId"
      ref="urlEl"
      dir="ltr"
      tabindex="0"
      class="mt-2 block max-h-16 overflow-y-auto rounded-lg bg-ink-50 px-2.5 py-1.5 text-start font-mono text-[0.75rem] leading-5 text-ink-800 [overflow-wrap:anywhere] selection:bg-brand-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
      :aria-label="t('editor.ai_chat.prefill_links.url_label', { recipient: link.recipient || t('editor.ai_chat.prefill_links.recipient_fallback') })"
      data-testid="ai-chat-prefill-link-url"
    >{{ link.url }}</code>

    <div class="mt-2 flex flex-wrap items-center gap-2">
      <UButton
        size="xs"
        color="primary"
        :icon="copied ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'"
        :label="copied ? t('editor.ai_chat.prefill_links.copied') : t('editor.ai_chat.prefill_links.copy')"
        :aria-describedby="urlId"
        data-testid="ai-chat-prefill-link-copy"
        @click="copyLink"
      />
      <UButton
        size="xs"
        color="neutral"
        variant="outline"
        icon="i-heroicons-arrow-top-right-on-square"
        :to="link.url"
        target="_blank"
        rel="noopener noreferrer"
        :label="t('editor.ai_chat.prefill_links.open')"
        :aria-label="t('editor.ai_chat.prefill_links.open_label')"
        data-testid="ai-chat-prefill-link-open"
        @click="emit('opened')"
      />
    </div>
    <p
      v-if="copyFailed"
      class="mt-1.5 text-xs leading-5 text-amber-800"
      role="status"
      data-testid="ai-chat-prefill-link-copy-failed"
    >{{ t('editor.ai_chat.prefill_links.copy_failed') }}</p>
    <span class="sr-only" aria-live="polite">{{ copied ? t('editor.ai_chat.prefill_links.copied') : '' }}</span>
  </div>
</template>

<script setup>
const props = defineProps({
  link: { type: Object, required: true },
  // An undone turn took its lock back; the link itself still works.
  rolledBack: { type: Boolean, default: false },
})

const emit = defineEmits(['copied', 'opened'])

const { t } = useI18n()
const urlId = useId()
const urlEl = ref(null)
const copied = ref(false)
const copyFailed = ref(false)
let timer = null

function displayValue(field) {
  if (field.type === 'checkbox') {
    return field.value === 'true' ? t('common.yes') : t('common.no')
  }
  return field.value
}

/**
 * The selection copy, for where the async clipboard is unavailable or refused
 * — an editor opened over plain http on a local network, an embedded browser.
 * Reports whether the browser says it copied, which is all it will tell us.
 */
function selectionCopy(value) {
  try {
    const area = document.createElement('textarea')
    area.value = value
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const done = document.execCommand?.('copy') === true
    area.remove()
    return done
  } catch {
    return false
  }
}

/**
 * Copy the link, and only say so when it really was copied.
 *
 * "הקישור הועתק" on a copy that silently failed sends the owner off to paste
 * whatever was on their clipboard before — another client's link, quite
 * possibly. When neither route works the address is selected instead, so a
 * keyboard copy is one keystroke away, and the card says what to do.
 */
function copyLink() {
  const url = props.link.url
  copyFailed.value = false
  const viaApi = typeof navigator !== 'undefined' && navigator.clipboard?.writeText
    ? navigator.clipboard.writeText(url).then(() => true, () => false)
    : Promise.resolve(false)

  return viaApi.then((done) => {
    if (done || selectionCopy(url)) {
      copied.value = true
      emit('copied')
      clearTimeout(timer)
      timer = setTimeout(() => { copied.value = false }, 2000)
      return
    }

    copied.value = false
    copyFailed.value = true
    selectUrl()
  })
}

function selectUrl() {
  const element = urlEl.value
  const selection = typeof window !== 'undefined' ? window.getSelection?.() : null
  if (!element || !selection) return

  const range = document.createRange()
  range.selectNodeContents(element)
  selection.removeAllRanges()
  selection.addRange(range)
  element.focus()
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

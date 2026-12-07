<template>
  <section ref="root" class="space-y-2.5" :aria-labelledby="headingId" data-testid="review-agent-message">
    <div class="flex items-center gap-2">
      <h3 :id="headingId" class="text-sm font-semibold text-ink-900">{{ t('review.message.title') }}</h3>
      <span class="ms-auto text-xs text-ink-500" aria-live="polite">
        <template v-if="saving">{{ t('review.message.saving') }}</template>
        <template v-else-if="savedAt">{{ t('review.message.saved') }}</template>
      </span>
    </div>

    <p v-if="!expanded" class="preview" :class="{ 'preview--short': !long }"><ReviewBidi :text="draft" /></p>
    <UTextarea
      v-else
      ref="field"
      v-model="draft"
      :dir="fieldDir(draft)"
      :rows="10"
      autoresize
      :maxrows="22"
      class="w-full"
      :disabled="!canWrite"
      :aria-labelledby="headingId"
      @update:model-value="schedule"
      @blur="flush"
    />

    <div class="flex flex-wrap items-center gap-1.5">
      <UButton
        size="sm"
        class="min-h-11"
        color="neutral"
        variant="outline"
        :icon="copied ? 'i-heroicons-check' : 'i-heroicons-document-duplicate'"
        :label="copied ? t('review.message.copied') : t('review.message.copy')"
        data-testid="review-message-copy"
        @click="copy"
      />
      <UButton
        size="sm"
        class="min-h-11"
        color="neutral"
        variant="outline"
        icon="i-heroicons-chat-bubble-left-ellipsis"
        :to="whatsapp"
        target="_blank"
        rel="noopener noreferrer"
        :label="t('review.message.whatsapp')"
      />
      <UButton
        size="sm"
        class="min-h-11"
        color="neutral"
        variant="outline"
        icon="i-heroicons-envelope"
        :to="mail"
        :label="t('review.message.mail')"
      />
      <UButton
        class="ms-auto min-h-11"
        size="sm"
        color="neutral"
        variant="link"
        :label="expanded ? t('review.message.collapse') : (canWrite ? t('review.message.edit') : t('review.message.show'))"
        @click="toggle"
      />
    </div>
  </section>
</template>

<script setup>
/**
 * The message for the agent: generated from what is still open, editable,
 * sent by copy, WhatsApp or mail. Edits are saved as staff type (and once
 * saved the message is theirs — dismissing a finding no longer rewrites it).
 */
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import ReviewBidi from '~/components/review/ReviewBidi.vue'
import { fieldDir } from '~/lib/bidi.js'
import { mailtoLink, whatsappLink } from '~/lib/review/format'

const props = defineProps({
  message: { type: String, default: '' },
  subject: { type: String, default: '' },
  canWrite: { type: Boolean, default: true },
  save: { type: Function, required: true },
})

const { t } = useI18n()
const root = ref(null)
const field = ref(null)
const expanded = ref(false)
const draft = ref(props.message || '')
const saving = ref(false)
const savedAt = ref(null)
const copied = ref(false)
const dirty = ref(false)
const headingId = 'review-agent-message-title'
let timer = null
let copiedTimer = null

const long = computed(() => (draft.value || '').split('\n').length > 5)
const whatsapp = computed(() => whatsappLink(draft.value))
const mail = computed(() => mailtoLink(props.subject, draft.value))

watch(() => props.message, (next) => {
  if (!dirty.value) draft.value = next || ''
})

function schedule() {
  if (!props.canWrite) return
  dirty.value = true
  clearTimeout(timer)
  timer = setTimeout(flush, 900)
}

function flush() {
  clearTimeout(timer)
  if (!dirty.value || !props.canWrite) return
  const text = draft.value
  saving.value = true
  Promise.resolve(props.save(text))
    .then(() => {
      if (draft.value === text) dirty.value = false
      savedAt.value = Date.now()
    })
    .catch(() => {})
    .finally(() => { saving.value = false })
}

function copy() {
  const text = draft.value || ''
  navigator.clipboard?.writeText(text)
    .then(() => {
      copied.value = true
      clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => { copied.value = false }, 1600)
    })
    .catch(() => useAlert().error(t('review.message.copy_failed')))
}

function toggle() {
  expanded.value = !expanded.value
  if (!expanded.value) flush()
}

/** Opened from the verdict strip: show it, in view, ready to edit. */
function reveal() {
  expanded.value = true
  nextTick(() => {
    root.value?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    root.value?.querySelector('textarea')?.focus({ preventScroll: true })
  })
}

onBeforeUnmount(() => {
  flush()
  clearTimeout(copiedTimer)
})

defineExpose({ reveal })
</script>

<style scoped>
.preview {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  border-radius: var(--radius-md);
  background: var(--color-surface-sunken);
  padding: 10px 12px;
  font-size: 0.8125rem;
  line-height: 20px;
  color: var(--color-ink-700);
  white-space: pre-line;
}

.preview--short {
  -webkit-line-clamp: unset;
}
</style>

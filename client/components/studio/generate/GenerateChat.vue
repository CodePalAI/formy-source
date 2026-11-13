<template>
  <section class="flex min-h-[22rem] flex-col rounded-2xl border border-ink-200 bg-white shadow-sm lg:min-h-0" data-testid="studio-generate-chat">
    <header class="border-b border-ink-100 px-4 py-3 sm:px-5">
      <h2 class="flex items-center gap-2 text-base font-semibold text-ink-900">
        <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100" aria-hidden="true">
          <UIcon name="i-heroicons-sparkles" class="h-4 w-4" />
        </span>
        {{ t('studio.generate.chat_title') }}
      </h2>
      <p v-if="messages.length || pending" class="mt-1 text-sm leading-6 text-ink-600">{{ t('studio.generate.chat_subtitle') }}</p>
    </header>

    <div class="flex min-h-0 flex-1 flex-col">
      <div
        ref="log"
        class="flex-1 space-y-3 overflow-y-auto px-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/60 sm:px-5"
        tabindex="0"
        role="log"
        :aria-label="t('studio.generate.chat_title')"
        aria-live="polite"
        data-testid="studio-generate-chat-log"
      >
        <!-- Before the first message: one line, and the examples that fit whole (all four where there is room), with no scroll of their own -->
        <div v-if="!messages.length" class="space-y-2.5">
          <p class="text-sm leading-6 text-ink-700">
            {{ t('studio.generate.chat_empty_prompt') }}
          </p>
          <div class="grid gap-1.5" role="group" :aria-label="t('studio.generate.examples_label')">
            <button
              v-for="example in shownExamples"
              :key="example.key"
              type="button"
              data-example
              class="w-full min-w-0 whitespace-normal break-words rounded-xl border border-ink-200 bg-white px-3 py-1.5 text-start text-sm leading-6 text-ink-700 t-fast hover:border-brand-200 hover:bg-brand-50 hover:text-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2 active:scale-[0.97] motion-reduce:transition-none disabled:opacity-60"
              :disabled="pending"
              :data-testid="`studio-generate-example-${example.key}`"
              @click="useExample(example.text)"
            >
              {{ example.text }}
            </button>
          </div>
        </div>

        <article
          v-for="message in messages"
          :key="message.id"
          class="flex"
          :class="message.role === 'user' ? 'justify-end' : 'justify-start'"
        >
          <div
            class="max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 shadow-sm"
            :class="bubbleClass(message)"
            :data-testid="`studio-generate-message-${message.role}`"
          >
            <p class="whitespace-pre-line" dir="auto">{{ message.content }}</p>
            <p v-if="message.notRendered" class="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-900">
              <UIcon name="i-heroicons-clock" class="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              {{ t('studio.generate.not_rendered') }}
            </p>
            <!-- Stopped by the person: said calmly, the notice under the chat says what may already be in -->
            <p v-if="message.status === 'failed' && message.stopped" class="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-ink-600" data-testid="studio-generate-message-stopped">
              <UIcon name="i-heroicons-stop-circle" class="h-4 w-4" aria-hidden="true" />
              {{ t('studio.generate.message_stopped') }}
              <button
                v-if="message.retryable !== false"
                type="button"
                data-testid="studio-generate-retry-turn"
                class="rounded-full bg-ink-200/70 px-2 py-1 text-ink-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60 focus-visible:ring-offset-2"
                :disabled="pending"
                @click="$emit('retry', message.id)"
              >
                {{ t('studio.generate.retry_turn') }}
              </button>
            </p>
            <p v-else-if="message.status === 'failed'" class="mt-2 flex flex-wrap items-center gap-2 text-xs font-medium text-red-700">
              <UIcon name="i-heroicons-exclamation-triangle" class="h-4 w-4" aria-hidden="true" />
              {{ t('studio.generate.message_not_sent') }}
              <button
                v-if="message.retryable !== false"
                type="button"
                data-testid="studio-generate-retry-turn"
                class="rounded-full bg-red-100 px-2 py-1 text-red-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/60 focus-visible:ring-offset-2"
                :disabled="pending"
                @click="$emit('retry', message.id)"
              >
                {{ t('studio.generate.retry_turn') }}
              </button>
            </p>
          </div>
        </article>

        <div v-if="pending" class="flex justify-start" data-testid="studio-generate-assistant-loading">
          <div class="max-w-[80%] rounded-2xl bg-white px-4 py-3 text-sm text-ink-600 shadow-sm ring-1 ring-ink-200">
            <p class="flex items-center gap-2">
              <UIcon name="i-heroicons-arrow-path" class="h-4 w-4 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />
              {{ followUp ? t('studio.generate.preview_updating') : t('studio.generate.assistant_thinking') }}
            </p>
            <!-- Beside the form the preview's wait offers the stop; on a phone it may be out of view -->
            <p v-if="elapsed" class="mt-0.5 flex flex-wrap items-center gap-x-3 ps-6 text-xs tabular-nums text-ink-500">
              <span aria-hidden="true">{{ t('studio.generate.elapsed', { count: elapsed }, elapsed) }}</span>
              <UButton v-if="elapsed >= SLOW_AFTER_SECONDS" color="neutral" variant="link" size="xs" class="p-0 lg:hidden" :label="t('studio.generate.cancel')" @click="$emit('cancel')" />
            </p>
          </div>
        </div>
      </div>

      <div class="border-t border-ink-100 p-4 sm:p-5">
        <!-- A step to take first (a whole form's place to mark): said calmly, with the way to it -->
        <div v-if="error && errorAction" class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-brand-50 px-3 py-2.5 text-sm leading-6 text-ink-800 ring-1 ring-inset ring-brand-100" role="status" data-testid="studio-generate-step-needed">
          <p class="min-w-0 flex-1 basis-60 text-pretty">{{ error }}</p>
          <UButton color="primary" variant="solid" size="sm" icon="i-heroicons-cursor-arrow-rays" :to="errorAction.to" :label="errorAction.label" data-testid="studio-generate-step-action" />
        </div>
        <div v-else-if="error" class="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm leading-6 text-amber-900" role="alert">
          <div class="flex items-start gap-2">
            <UIcon name="i-heroicons-exclamation-triangle" class="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p class="min-w-0 text-pretty">{{ error }}</p>
          </div>
        </div>

        <!-- Once there is a form, the box changes that form: said in its label and its example -->
        <UFormField :label="followUp ? t('studio.generate.composer_label_followup') : t('studio.generate.composer_label')" name="generate-message" class="w-full">
          <UTextarea
            ref="textarea"
            v-model="draft"
            :placeholder="followUp ? t('studio.generate.composer_placeholder_followup') : t('studio.generate.composer_placeholder')"
            :rows="messages.length ? 3 : 2"
            :maxrows="7"
            autoresize
            :readonly="pending"
            :aria-busy="pending ? 'true' : undefined"
            :maxlength="2000"
            class="w-full"
            :ui="{ base: 'text-base leading-7' }"
            :dir="fieldDir(draft)"
            data-testid="studio-generate-input"
            @keydown="onKeydown"
          />
        </UFormField>

        <div class="mt-3 flex flex-wrap items-center gap-2" :class="messages.length ? 'justify-between' : 'justify-end'">
          <span v-if="messages.length" class="text-xs text-ink-500">{{ t('studio.generate.composer_hint') }}</span>
          <UButton
            color="primary"
            icon="i-heroicons-paper-airplane"
            :label="pending ? t('studio.generate.sending') : t('studio.generate.send')"
            :loading="pending"
            :disabled="!canSend"
            data-testid="studio-generate-send"
            @click="submit"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { fieldDir } from '~/lib/studio/format'
import { wholeItems } from '~/lib/studio/generate'

const props = defineProps({
  messages: { type: Array, default: () => [] },
  pending: { type: Boolean, default: false },
  /** When the turn being waited for began (ms). */
  startedAt: { type: Number, default: null },
  error: { type: String, default: '' },
  /** The error is a step to take first, with its way (`{ label, to }`): said calmly, not as a failure. */
  errorAction: { type: Object, default: null },
  /** A form is already written: the next message changes it. */
  followUp: { type: Boolean, default: false },
})

const emit = defineEmits(['send', 'retry', 'cancel'])

// Past the usual 20 to 30 seconds, the wait offers a way out (as the preview does).
const SLOW_AFTER_SECONDS = 32
const { t } = useI18n()

const draft = ref('')
const textarea = ref(null)
const log = ref(null)

const examples = computed(() => [
  { key: 'travel', text: t('studio.generate.examples.travel') },
  { key: 'allowance', text: t('studio.generate.examples.allowance') },
  { key: 'bank', text: t('studio.generate.examples.bank') },
  { key: 'declaration', text: t('studio.generate.examples.declaration') },
])

/**
 * Before the first message the examples are offered whole, never cut by the
 * log's edge: as many as fit (a laptop's narrow column may hold two or three),
 * the rest left out. A phone's log grows with them, so all four show there.
 */
const examplesShown = ref(null)
const shownExamples = computed(() => (examplesShown.value === null ? examples.value : examples.value.slice(0, examplesShown.value)))

function fitExamples() {
  if (props.messages.length || !log.value) return
  examplesShown.value = null
  nextTick(() => {
    const el = log.value
    if (!el || props.messages.length || !el.clientHeight) return
    const limit = el.getBoundingClientRect().top + el.clientHeight - (Number.parseFloat(getComputedStyle(el).paddingBottom) || 0)
    const bottoms = [...el.querySelectorAll('[data-example]')].map(button => button.getBoundingClientRect().bottom)
    if (bottoms.length) examplesShown.value = wholeItems(bottoms, limit)
  })
}

useResizeObserver(log, fitExamples)
watch(() => props.messages.length, (count) => {
  if (!count) fitExamples()
})
// The examples wrap by the font's own widths: measured again once it has loaded
onMounted(() => {
  document.fonts?.ready?.then(fitExamples)
})

const canSend = computed(() => draft.value.trim().length > 0 && !props.pending)

// The seconds since the request went, so a 20-second wait never looks frozen.
const now = ref(Date.now())
let ticker = null
watch(() => props.pending, (pending) => {
  clearInterval(ticker)
  ticker = null
  now.value = Date.now()
  if (pending) ticker = setInterval(() => { now.value = Date.now() }, 1000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(ticker))
const elapsed = computed(() => (props.pending && props.startedAt ? Math.max(0, Math.floor((now.value - props.startedAt) / 1000)) : 0))

watch(() => [props.messages.length, props.pending], () => {
  nextTick(() => {
    if (log.value) log.value.scrollTop = log.value.scrollHeight
  })
})

/** The person's words in ink: the studio's blue is kept for what changed. */
function bubbleClass(message) {
  if (message.role === 'assistant') return 'bg-white text-ink-800 ring-1 ring-ink-200'
  if (message.status === 'failed' && !message.stopped) return 'bg-red-50 text-red-950 ring-1 ring-red-200'
  return 'bg-ink-100 text-ink-900'
}

function useExample(example) {
  draft.value = example
  nextTick(() => textarea.value?.textareaRef?.focus?.())
}

function submit() {
  const content = draft.value.trim()
  if (!content || props.pending) return
  draft.value = ''
  emit('send', content)
}

/** The message box, for focus to come back to after a turn or a template. */
function focusComposer(options) {
  textarea.value?.textareaRef?.focus?.(options)
}

defineExpose({ focusComposer })

function onKeydown(event) {
  if (event.key !== 'Enter') return
  if (event.shiftKey) return
  event.preventDefault()
  submit()
}
</script>

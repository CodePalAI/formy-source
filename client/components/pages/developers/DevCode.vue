<template>
  <figure class="my-5 overflow-hidden rounded-lg border border-ink-800 bg-ink-950 text-ink-50 shadow-sm">
    <figcaption
      v-if="title"
      class="flex items-center justify-between gap-3 border-b border-ink-800 px-4 py-2 text-xs font-semibold text-ink-300"
    >
      <span>{{ title }}</span>
    </figcaption>
    <div class="relative">
      <pre
        class="overflow-x-auto px-4 py-3 pe-14 text-[0.82rem] leading-6"
        tabindex="0"
        :aria-label="title ? `${title} code` : `${languageName} code`"
      ><code class="font-mono">{{ code }}</code></pre>
      <button
        type="button"
        class="absolute end-2 top-2 inline-flex min-h-9 items-center rounded-md border border-ink-700 bg-ink-900 px-2.5 text-xs font-semibold text-ink-200 hover:bg-ink-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400"
        :aria-label="copied ? 'Copied' : 'Copy code'"
        @click="copyCode"
      >
        {{ copied ? 'Copied' : 'Copy' }}
      </button>
      <span class="sr-only" aria-live="polite">{{ announcement }}</span>
    </div>
    <figcaption
      v-if="caption"
      class="border-t border-ink-800 bg-ink-900 px-4 py-2 text-xs leading-5 text-ink-300"
    >
      <DevRichText :text="caption" />
    </figcaption>
  </figure>
</template>

<script setup>
// A code sample in the developer docs: the exact text, left to right, with a
// copy button. No syntax highlighter: the samples are short, and a plain block
// is what a screen reader and a copy-paste both get right.
import { computed, onBeforeUnmount, ref } from 'vue'
import DevRichText from '~/components/pages/developers/DevRichText.vue'

const props = defineProps({
  code: { type: String, required: true },
  lang: { type: String, default: 'text' },
  title: { type: String, default: '' },
  caption: { type: String, default: '' },
})

const LANGUAGE_NAMES = {
  bash: 'Shell',
  json: 'JSON',
  javascript: 'JavaScript',
  python: 'Python',
  php: 'PHP',
  html: 'HTML',
  http: 'HTTP',
  text: 'Text',
}

const languageName = computed(() => LANGUAGE_NAMES[props.lang] || 'Code')
const copied = ref(false)
const announcement = ref('')
let resetTimer = null
let announceTimer = null

function copyCode() {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return
  // The live region empties now and fills 150 ms later, in a later task, so
  // a second copy before the reset is announced again. If both changes fell
  // in one task, a screen reader could see no change.
  clearTimeout(resetTimer)
  clearTimeout(announceTimer)
  announcement.value = ''
  navigator.clipboard.writeText(props.code)
    .then(() => {
      clearTimeout(resetTimer)
      clearTimeout(announceTimer)
      copied.value = true
      announceTimer = setTimeout(() => { announcement.value = 'Copied' }, 150)
      resetTimer = setTimeout(() => {
        copied.value = false
        announcement.value = ''
      }, 2000)
    })
    .catch(() => { copied.value = false })
}

onBeforeUnmount(() => {
  clearTimeout(resetTimer)
  clearTimeout(announceTimer)
})
</script>

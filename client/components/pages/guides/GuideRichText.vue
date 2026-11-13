<template>
  <component :is="tag">
    <template
      v-for="(part, index) in parts"
      :key="index"
    >
      <template v-if="part.type === 'text'">{{ part.text }}</template>
      <strong
        v-else-if="part.type === 'label' && !part.quoted"
        class="font-semibold text-ink-950"
      >{{ part.label }}</strong>
      <span v-else-if="part.type === 'label'">"{{ part.label }}"</span>
      <bdi
        v-else-if="part.type === 'ext'"
        dir="ltr"
        class="font-semibold text-ink-950"
      >{{ part.text }}</bdi>
      <code
        v-else-if="part.type === 'code'"
        dir="ltr"
        class="rounded bg-surface-sunken px-1 py-0.5 font-mono text-[0.9em] text-ink-900"
      >{{ part.text }}</code>
      <a
        v-else-if="part.type === 'link' && part.external"
        :href="part.to"
        target="_blank"
        rel="noopener noreferrer"
        class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
      >{{ part.text }}</a>
      <NuxtLink
        v-else-if="part.type === 'link'"
        :to="part.to"
        class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
      >{{ part.text }}</NuxtLink>
    </template>
  </component>
</template>

<script setup>
// One string of a workflow guide (data/guides/*.js), written in the help
// center's small markup (lib/help/rich-text.js): interface labels in bold, or
// quoted when the label is a whole message; another product's labels and typed
// values left to right; links. The labels resolve from the guides' own registry
// (data/guides/ui-labels.js). Nothing from the data is ever rendered as HTML.
import { computed } from 'vue'
import { parseHelpRichText } from '~/lib/help/rich-text.js'
import { guideLabel } from '~/data/guides/ui-labels.js'

const props = defineProps({
  text: { type: String, required: true },
  tag: { type: String, default: 'span' },
})

// A label that is a sentence (a warning or a status message) reads better
// quoted than bolded.
const isMessage = (label) => label.length > 45 || /[.:!?]$/.test(label)

const parts = computed(() => parseHelpRichText(props.text).map((part) => {
  if (part.type !== 'label') return part
  const label = guideLabel(part.key) ?? part.key
  return { ...part, label, quoted: isMessage(label) }
}))
</script>

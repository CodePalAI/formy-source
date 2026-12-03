<template>
  <component :is="tag">
    <template
      v-for="(part, index) in parts"
      :key="index"
    >
      <template v-if="part.type === 'text'">{{ part.text }}</template>
      <bdi
        v-else-if="part.type === 'label'"
        lang="he"
        dir="rtl"
        class="font-semibold text-ink-950"
      >{{ part.label }}</bdi>
      <span
        v-else-if="part.type === 'ext'"
        class="font-semibold text-ink-950"
      >{{ part.text }}</span>
      <code
        v-else-if="part.type === 'code'"
        class="break-words rounded bg-surface-sunken px-1 py-0.5 font-mono text-[0.88em] text-ink-900"
      >{{ part.text }}</code>
      <a
        v-else-if="part.type === 'link' && part.external"
        :href="part.to"
        target="_blank"
        rel="noopener noreferrer"
        class="font-semibold text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-800"
      >{{ part.text }}</a>
      <a
        v-else-if="part.type === 'link' && part.to.startsWith('mailto:')"
        :href="part.to"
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
// One string of the developer docs (data/developers/*.js), in the help
// center's small markup (lib/help/rich-text.js): `code`, [links](/path), and
// [[key]] for a Formy interface label, which renders in Hebrew, right to left,
// exactly as the product shows it (data/developers/ui-labels.js). Nothing from
// the data is ever rendered as HTML.
import { computed } from 'vue'
import { parseDeveloperRichText } from '~/lib/developers/rich-text.js'

const props = defineProps({
  text: { type: String, required: true },
  tag: { type: String, default: 'span' },
})

const parts = computed(() => parseDeveloperRichText(props.text))
</script>

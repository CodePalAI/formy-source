<template>
  <div
    class="text-block"
    :class="classes"
  >
    <div v-if="media && media.url" class="mb-3" :class="ui.media({ class: props.ui?.slots?.media })">
      <BlockMediaLayout
        :image="media"
        :fallback-height="''"
        :class="ui.mediaComponent({ class: props.ui?.slots?.mediaComponent })"
        :img-class="ui.mediaImg({ class: props.ui?.slots?.mediaImg })"
      />
    </div>
    <div class="text-block-content" v-html="processedContent" />
  </div>
  
</template>

<script setup>
import { renderMentionFallbacks, useParseMention } from '@/composables/components/useParseMention'
import { tv } from 'tailwind-variants'
import { textBlockTheme } from '~/lib/forms/themes/text-block.theme.js'
import BlockMediaLayout from '~/components/open/forms/components/BlockMediaLayout.vue'
import { inputWrapperTheme } from '~/lib/forms/themes/input-wrapper.theme.js'
import { normalizeThemeableColors } from '~/lib/forms/normalizeThemeableColors.js'
import { nestHeadingsUnder } from '~/lib/seo/demote-headings'

const props = defineProps({
  content: { type: String, required: true },
  mentionsAllowed: { type: Boolean, default: false },
  form: { type: Object, default: null },
  formData: { type: Object, default: null },
  size: { type: String, default: null },
  media: { type: Object, default: null },
  borderRadius: { type: String, default: null },
  ui: { type: Object, default: () => ({}) }
})

// Formy: when the embedding context already owns the page's <h1> (e.g. the
// template detail page injects a real <h1> for the template name), the
// preview must not emit a second <h1> from form authors' rich-text. A
// duplicate <h1> drops the page out of GSC's "Indexed" bucket and confuses
// screen readers about the page outline. The host page provides
// `formHeadingDemoteLevel` (0 = no shift, 1 = the host owns the <h1> so
// content starts at <h2>, etc.). The re-nesting itself lives in
// ~/lib/seo/demote-headings so the template page and this preview cannot
// drift apart.
const headingDemoteLevel = inject('formHeadingDemoteLevel', 0)

// A mention shows its fallback until the block has mounted, and the answer from
// then on. Values are read in with DOMParser, which the server does not have,
// and the hydrating render must produce the server's HTML exactly: Vue does not
// patch `v-html` while hydrating, so whatever the server sent would stay on the
// page. A block rendered in the browser flips before anything is painted.
const mentionsReady = ref(false)
onMounted(() => {
  mentionsReady.value = true
})

const withMentions = (content) => {
  if (!props.mentionsAllowed) return content
  if (!mentionsReady.value || !props.form || !props.formData) return renderMentionFallbacks(content)
  return useParseMention(content, true, props.form, props.formData, { forDisplay: true })
}

const processedContent = computed(() => {
  const parsed = withMentions(props.content)
  // hostLevel is the heading level the embedding page owns; demote 0 means
  // nothing above us, so leave the author's structure untouched.
  const demote = unref(headingDemoteLevel) || 0
  const rebased = demote > 0 ? nestHeadingsUnder(parsed, demote) : parsed
  // Let neutral (black/gray/white) inline text colors follow the form theme so
  // author content stays readable on both light and dark surfaces.
  return normalizeThemeableColors(rebased)
})

const injectedSize = inject('formSize', null)
const injectedBorderRadius = inject('formBorderRadius', null)
const resolvedSize = computed(() => props.size || injectedSize?.value || 'md')
const variants = computed(() => tv(textBlockTheme))
const classes = computed(() => variants.value({ size: resolvedSize.value }).root())

// Media UI (reuse input wrapper theme for border radius handling)
const resolvedBorderRadius = computed(() => props.borderRadius || injectedBorderRadius?.value || 'small')
const ui = computed(() => {
  return tv(inputWrapperTheme, props.ui)({
    borderRadius: resolvedBorderRadius.value,
    mediaStyle: 'intrinsic'
  })
})
</script>

<style>
@reference '~/css/app.css';

.text-block h1 {
  @apply mb-2;
}
.text-block h2 {
  @apply mb-1;
}

.text-block-content,
.text-block-content :is(h1, h2, h3, h4, h5, h6, p, ul, ol, li, blockquote) {
  direction: inherit;
  text-align: inherit !important;
}
</style>

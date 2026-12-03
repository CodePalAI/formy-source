import * as Vue from 'vue'

import { captureSources } from '../../lib/seo/capture-variants.js'

// components/pages/CaptureSources.vue for the tests that render a page's
// template without a Nuxt build: the same <source> elements, from the same
// data/seo/capture-variants.generated.js, as a build with no stale copies
// serves them, at the master's own path (the tests' publicAssetUrl).
export const CaptureSources = Vue.defineComponent({
  props: {
    jpg: { type: String, default: '' },
    webp: { type: String, default: '' },
    sizes: { type: String, default: '' },
  },
  setup: (props) => () => captureSources({ jpg: props.jpg, webp: props.webp }, { sizes: props.sizes })
    .map((source) => Vue.h('source', { key: source.type, srcset: source.srcset, type: source.type, sizes: source.sizes })),
})

type Shot = { jpg?: string, webp?: string }

/** The markup CaptureSources renders for a capture shown at `sizes`. */
export const captureSourcesHtml = (shot: Shot, sizes = '') => captureSources(shot, { sizes })
  .map((source) => `<source srcset="${source.srcset}" type="${source.type}"${source.sizes ? ` sizes="${source.sizes}"` : ''}>`)
  .join('')

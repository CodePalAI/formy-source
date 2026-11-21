<template>
  <source
    v-for="source in sources"
    :key="source.type"
    :srcset="source.srcset"
    :type="source.type"
    :sizes="source.sizes"
  >
</template>

<script setup>
// The <source> elements of a product capture, inside its <picture>: AVIF and
// WebP copies at the widths it has (lib/seo/capture-variants.js), or its
// single WebP until it has copies. The <img> beside them keeps loading the
// master, whose URL the page's JSON-LD names. `sizes` says how wide the page
// shows the capture, in CSS pixels, at each breakpoint.
import { computed } from 'vue'

const props = defineProps({
  jpg: { type: String, default: '' },
  webp: { type: String, default: '' },
  sizes: { type: String, default: '' },
})

const captureSources = useCaptureSources()
const sources = computed(() => captureSources({ jpg: props.jpg, webp: props.webp }, { sizes: props.sizes }))
</script>

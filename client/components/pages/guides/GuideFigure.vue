<template>
  <figure
    v-if="shot"
    class="mt-5"
    :class="WIDTH_CLASS[shot.display] || ''"
    data-testid="guide-figure"
  >
    <a
      :href="publicAssetUrl(shot.jpg)"
      target="_blank"
      rel="noopener"
      class="block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
    >
      <picture>
        <source
          :srcset="publicAssetUrl(shot.webp)"
          type="image/webp"
        >
        <img
          :src="publicAssetUrl(shot.jpg)"
          :alt="shot.alt"
          :width="shot.width"
          :height="shot.height"
          :loading="eager ? 'eager' : 'lazy'"
          :fetchpriority="eager ? 'high' : 'auto'"
          decoding="async"
          class="h-auto w-full rounded-lg border border-ink-200 bg-white shadow-sm"
        >
      </picture>
    </a>
    <figcaption class="mt-2 text-sm leading-6 text-ink-600">
      {{ shot.caption }}
    </figcaption>
  </figure>
</template>

<script setup>
// One real screenshot of the product in a workflow guide, next to the stage it
// shows (data/guides/figures.js). A phone capture is shown at phone width and a
// tall dialog at half the column, rather than stretched across it; a click
// opens the full-size file.
import { computed } from 'vue'
import { guideFigure } from '~/data/guides/figures.js'

const props = defineProps({
  name: { type: String, required: true },
  // The guide's first figure loads eagerly: it is the page's primary image.
  eager: { type: Boolean, default: false },
})

const WIDTH_CLASS = { phone: 'max-w-xs', narrow: 'max-w-xl' }

const publicAssetUrl = usePublicAssetUrl()
const shot = computed(() => guideFigure(props.name))
</script>

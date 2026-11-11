<template>
  <figure
    v-if="shot"
    class="mt-4"
    :class="WIDTH_CLASS[shot.display] || ''"
    data-testid="help-figure"
  >
    <a
      :href="publicAssetUrl(shot.jpg)"
      target="_blank"
      rel="noopener"
      class="block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
    >
      <picture>
        <CaptureSources
          :jpg="shot.jpg"
          :webp="shot.webp"
          :sizes="articleCaptureSizes(shot.display)"
        />
        <img
          :src="publicAssetUrl(shot.jpg)"
          :alt="shot.alt"
          :width="shot.width"
          :height="shot.height"
          loading="lazy"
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
// One real screenshot in a help article, next to the step it shows
// (data/help/screenshots.js). A phone capture is shown at phone width and a
// tall dialog at half the column, rather than stretched across it; a click
// opens the full-size file.
import { computed } from 'vue'
import CaptureSources from '~/components/pages/CaptureSources.vue'
import { articleCaptureSizes } from '~/lib/seo/capture-variants.js'
import { helpScreenshot } from '~/data/help/screenshots.js'

const props = defineProps({
  name: { type: String, required: true },
})

const WIDTH_CLASS = { phone: 'max-w-xs', narrow: 'max-w-xl' }

const publicAssetUrl = usePublicAssetUrl()
const shot = computed(() => helpScreenshot(props.name))
</script>

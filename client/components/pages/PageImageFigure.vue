<template>
  <figure
    v-if="picture"
    :class="frame === 'phone' ? 'mx-auto w-full max-w-[18rem]' : 'w-full'"
    :data-page-figure="figure.id"
  >
    <div
      class="overflow-hidden border border-transparent bg-white outline outline-1 -outline-offset-1 outline-black/10"
      :class="FRAME_CLASSES[frame] || FRAME_CLASSES.plain"
    >
      <picture>
        <source
          v-for="source in picture.sources"
          :key="source.type"
          :type="source.type"
          :srcset="source.srcset"
          :sizes="source.sizes"
        >
        <img
          :src="picture.src"
          :srcset="picture.srcset"
          :sizes="picture.sizes"
          :width="picture.width"
          :height="picture.height"
          :alt="picture.alt"
          :loading="eager ? 'eager' : 'lazy'"
          :fetchpriority="eager ? 'high' : undefined"
          decoding="async"
          class="block h-auto w-full"
        >
      </picture>
    </div>
    <figcaption
      v-if="figure.caption"
      class="mt-3 text-sm leading-6 text-neutral-600"
      :class="frame === 'phone' ? 'text-center' : 'text-start'"
    >
      {{ figure.caption }}
    </figcaption>
  </figure>
</template>

<script setup>
// One of a page's own figures (lib/seo/page-images.js): a real capture of the
// product, or a drawn diagram, with its alt text and caption. AVIF where the
// browser takes it, WebP otherwise, each at the widths the figure was made at.
// The page's structured data names the same file the image element loads
// (pageFigureImageObject), so Google can tie the two together.
import { computed } from 'vue'
import { pageFigurePicture } from '~/lib/seo/page-images.js'

const props = defineProps({
  figure: { type: Object, default: null },
  // 'phone' shows a phone capture at phone width, with rounded corners;
  // 'cover' is a blog post's cover, the width of the text, with no caption.
  frame: { type: String, default: 'plain' },
  // Only the page's largest image above the fold loads eagerly.
  eager: { type: Boolean, default: false },
  sizes: { type: String, default: '' },
})

const publicAssetUrl = usePublicAssetUrl()
const FRAME_CLASSES = {
  phone: 'rounded-[1.75rem] shadow-lg shadow-neutral-900/10',
  cover: 'rounded-lg shadow-pop',
  plain: 'rounded-lg shadow-sm',
}
const DEFAULT_SIZES = {
  phone: '(min-width: 400px) 288px, 72vw',
  cover: '(min-width: 816px) 768px, (min-width: 640px) calc(100vw - 48px), calc(100vw - 40px)',
  plain: '(min-width: 896px) 896px, 92vw',
}
const picture = computed(() => pageFigurePicture(props.figure, {
  assetUrl: publicAssetUrl,
  sizes: props.sizes || DEFAULT_SIZES[props.frame] || DEFAULT_SIZES.plain,
}))
</script>

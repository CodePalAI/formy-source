<template>
  <figure
    v-if="picture"
    :class="FIGURE_CLASSES[frame] || FIGURE_CLASSES.plain"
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
      class="mt-3 text-sm leading-6"
      :class="[CAPTION_COLORS[frame] || CAPTION_COLORS.plain, frame === 'phone' ? 'text-center text-balance' : 'text-start text-pretty']"
    >
      {{ figure.caption }}
      <span v-if="figure.link?.to && figure.link?.label" class="mt-1 block">
        <NuxtLink
          :to="figure.link.to"
          class="font-medium text-brand-600 underline decoration-brand-300 underline-offset-2 hover:text-brand-700"
        >{{ figure.link.label }}</NuxtLink>
      </span>
    </figcaption>
  </figure>
</template>

<script setup>
// One of a page's own figures (lib/seo/page-images.js): a real capture of the
// product, or a drawn diagram, with its alt text and caption. AVIF where the
// browser takes it, WebP otherwise, each at the widths the figure was made at.
// The page's structured data names the same file the image element loads
// (pageFigureImageObject), so Google can tie the two together. A figure that
// leads somewhere (`link`, `{ to, label }`, as a figure inside a blog post
// may) links to it under its caption.
import { computed } from 'vue'
import { pageFigurePicture } from '~/lib/seo/page-images.js'

const props = defineProps({
  figure: { type: Object, default: null },
  // 'phone' shows a phone capture at phone width, with rounded corners;
  // 'plain' a diagram or a capture inside a page's text, framed lightly;
  // 'cover' is a blog post's cover, the width of the text, with no caption;
  // 'hero' is a page's hero, beside its title (lg:col-span-5 of the
  // max-w-7xl lg:grid-cols-12 lg:gap-14 grid inside lg:px-10), and under it
  // on narrower screens, at most 576 px wide so a dense tablet never
  // stretches the 1200 px file.
  frame: { type: String, default: 'plain' },
  // Only the page's largest image above the fold loads eagerly.
  eager: { type: Boolean, default: false },
  sizes: { type: String, default: '' },
})

const publicAssetUrl = usePublicAssetUrl()
const FIGURE_CLASSES = {
  phone: 'mx-auto w-full max-w-[18rem]',
  hero: 'w-full max-w-xl lg:max-w-none',
  plain: 'w-full',
}
const FRAME_CLASSES = {
  phone: 'rounded-[1.75rem] shadow-lg shadow-neutral-900/10',
  cover: 'rounded-lg shadow-pop',
  hero: 'rounded-lg shadow-pop',
  plain: 'rounded-lg shadow-sm',
}
// A hero's caption takes the ink of the page around it.
const CAPTION_COLORS = {
  hero: 'text-ink-600',
  plain: 'text-neutral-600',
}
const DEFAULT_SIZES = {
  phone: '(min-width: 400px) 288px, 72vw',
  cover: '(min-width: 816px) 768px, (min-width: 640px) calc(100vw - 48px), calc(100vw - 40px)',
  hero: '(min-width: 1360px) 501px, (min-width: 1024px) calc(41.67vw - 66px), (min-width: 616px) 576px, calc(100vw - 2.5rem)',
  plain: '(min-width: 896px) 896px, 92vw',
}
const picture = computed(() => pageFigurePicture(props.figure, {
  assetUrl: publicAssetUrl,
  sizes: props.sizes || DEFAULT_SIZES[props.frame] || DEFAULT_SIZES.plain,
}))
</script>
